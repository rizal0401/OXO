"use client";

import { initializeApp, getApps, getApp } from "firebase/app";
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  query,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";
import {
  OnlineRoomSummary,
  P2PConnectionStatus,
  P2PMessage,
  RoomDeleteResult,
} from "./types";

const REGISTRY_DOC_ID = "000IDX";
const STALE_ROOM_MS = 15 * 60 * 1000;
const LOCAL_ROOMS_KEY = "oxo_local_rooms_v2";
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | null;
    email: string | null;
    emailVerified: boolean | null;
    isAnonymous: boolean;
    tenantId: string | null;
    providerInfo: Array<{ providerId: string | null; email: string | null }>;
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
      isAnonymous: true,
      tenantId: null,
      providerInfo: [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = String(e.code ?? "").toLowerCase();
  const msg = String(e.message ?? "").toLowerCase();
  return (
    code.includes("permission-denied") ||
    msg.includes("missing or insufficient permissions") ||
    msg.includes("permission_denied")
  );
}

function isDeletedPayload(payloadStr: unknown): boolean {
  if (typeof payloadStr !== "string" || !payloadStr) return false;
  if (payloadStr.includes('"deleted":true')) return true;
  try {
    const parsed = JSON.parse(payloadStr) as { deleted?: unknown };
    return parsed?.deleted === true;
  } catch {
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toRoomSummary(raw: {
  roomCode: string;
  status: string;
  variant: string;
  updatedAt: number;
  isStale: boolean;
}): OnlineRoomSummary {
  const isJoinable = raw.status === "waiting" && !raw.isStale;
  const isUnused =
    raw.status === "waiting" || raw.status === "closed" || raw.isStale;
  return {
    ...raw,
    isJoinable,
    isUnused,
  };
}

let cachedDb: Firestore | null = null;
let didTestConnection = false;

function getDb(): Firestore | null {
  if (typeof window === "undefined") return null;
  if (cachedDb) return cachedDb;
  try {
    const app =
      getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    try {
      cachedDb = initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      cachedDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }

    if (!didTestConnection && cachedDb) {
      didTestConnection = true;
      const dbRef = cachedDb;
      void (async () => {
        try {
          await getDocFromServer(doc(dbRef, "test", "connection"));
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.includes("the client is offline")
          ) {
            console.error("Please check your Firebase configuration.");
          }
        }
      })();
    }

    return cachedDb;
  } catch (err) {
    console.warn("Firebase initialization warning:", err);
    return null;
  }
}

type StatusListener = (status: P2PConnectionStatus) => void;
type MessageListener = (msg: P2PMessage) => void;

class OnlineP2PService {
  status: P2PConnectionStatus = P2PConnectionStatus.disconnected;
  roomCode: string | null = null;
  isHost = false;
  errorMessage: string | null = null;

  private currentVariant = "classic";
  private bc: BroadcastChannel | null = null;
  private firestoreUnsub: Unsubscribe | null = null;
  private hasEmittedConnected = false;
  private lastSeenSeq = 0;
  private localSeq = 1;
  private writeChain: Promise<void> = Promise.resolve();
  private canNativeList: boolean | null = null;
  private canNativeDelete: boolean | null = null;
  private readonly sessionId: string = `sess_${Math.random()
    .toString(36)
    .substring(2, 10)}_${Date.now().toString(36)}`;

  private statusListeners = new Set<StatusListener>();
  private messageListeners = new Set<MessageListener>();

  static generateRoomCode(length = 6): string {
    let out = "";
    for (let i = 0; i < length; i++) {
      out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    return out;
  }

  static normalizeRoomCode(input: string): string {
    return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribeMessages(listener: MessageListener): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  private emitStatus(next: P2PConnectionStatus): void {
    this.status = next;
    this.statusListeners.forEach((fn) => fn(next));
  }

  private emitMessage(msg: P2PMessage): void {
    this.messageListeners.forEach((fn) => fn(msg));
  }

  private readLocalFallbackRooms(): OnlineRoomSummary[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(LOCAL_ROOMS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw) as unknown;
      if (!Array.isArray(arr)) return [];
      const now = Date.now();
      return arr
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === "object" && item !== null
        )
        .map((item) => {
          const code = String(item.roomCode ?? "").toUpperCase();
          const status = String(item.status ?? "waiting");
          const variant = String(item.variant ?? "classic");
          const updatedAt =
            typeof item.updatedAt === "number" ? item.updatedAt : now;
          const isStale = Math.max(0, now - updatedAt) > STALE_ROOM_MS;
          return toRoomSummary({
            roomCode: code,
            status,
            variant,
            updatedAt,
            isStale,
          });
        })
        .filter((r) => r.roomCode.length === 6);
    } catch {
      return [];
    }
  }

  private writeLocalFallbackRooms(rooms: OnlineRoomSummary[]): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        LOCAL_ROOMS_KEY,
        JSON.stringify(rooms.slice(0, 40))
      );
    } catch {
      // Ignore storage errors.
    }
  }

  private upsertLocalFallbackRoom(room: OnlineRoomSummary): void {
    const list = this.readLocalFallbackRooms().filter(
      (r) => r.roomCode !== room.roomCode
    );
    list.unshift(room);
    this.writeLocalFallbackRooms(list);
  }

  private removeLocalFallbackRoom(code: string): void {
    const list = this.readLocalFallbackRooms().filter(
      (r) => r.roomCode !== code
    );
    this.writeLocalFallbackRooms(list);
  }

  private async fetchDocFresh(
    db: Firestore,
    code: string
  ) {
    const ref = doc(db, "pvp_rooms", code);
    try {
      return await getDocFromServer(ref);
    } catch {
      return await getDoc(ref);
    }
  }

  private async readRegistryState(db: Firestore): Promise<{
    exists: boolean;
    seq: number;
    codes: string[];
  }> {
    const snap = await this.fetchDocFresh(db, REGISTRY_DOC_ID);
    if (!snap || !snap.exists()) {
      return { exists: false, seq: 0, codes: [] };
    }
    const data = snap.data() as Record<string, unknown>;
    let codes: string[] = [];
    try {
      const parsed = JSON.parse(String(data.eventPayload ?? "{}")) as {
        codes?: unknown;
      };
      if (Array.isArray(parsed.codes)) {
        codes = parsed.codes.filter(
          (c): c is string =>
            typeof c === "string" &&
            c !== REGISTRY_DOC_ID &&
            /^[A-Z0-9]{6}$/.test(c)
        );
      }
    } catch {
      // Ignore malformed registry payload.
    }
    return {
      exists: true,
      seq: typeof data.seq === "number" ? data.seq : 1,
      codes,
    };
  }

  private async mutateRegistryCodes(
    db: Firestore,
    mutator: (codes: string[]) => string[]
  ): Promise<void> {
    const regRef = doc(db, "pvp_rooms", REGISTRY_DOC_ID);
    const boundedSender = this.sessionId.substring(0, 64);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const state = await this.readRegistryState(db);
        const updatedCodes = mutator([...state.codes])
          .filter(
            (c, idx, arr) =>
              typeof c === "string" &&
              c !== REGISTRY_DOC_ID &&
              /^[A-Z0-9]{6}$/.test(c) &&
              arr.indexOf(c) === idx
          )
          .slice(0, 40);
        const payloadJson = JSON.stringify({ codes: updatedCodes }).substring(
          0,
          4096
        );
        if (!state.exists) {
          await setDoc(regRef, {
            roomCode: REGISTRY_DOC_ID,
            status: "waiting",
            variant: "classic",
            hostSessionId: boundedSender,
            guestSessionId: "",
            lastSenderId: boundedSender,
            seq: 1,
            eventPayload: payloadJson,
            updatedAt: Date.now(),
          });
        } else {
          await updateDoc(regRef, {
            lastSenderId: boundedSender,
            seq: state.seq + 1,
            eventPayload: payloadJson,
            updatedAt: Date.now(),
          });
        }
        return;
      } catch (err) {
        if (attempt === 2) {
          console.warn("Registry sync warning:", err);
        } else {
          await delay(250 * (attempt + 1));
        }
      }
    }
  }

  async fetchRooms(): Promise<OnlineRoomSummary[]> {
    const db = getDb();
    if (!db) {
      return this.readLocalFallbackRooms();
    }

    const roomMap = new Map<string, Record<string, unknown>>();
    const deadCodes: string[] = [];

    if (this.canNativeList !== false) {
      try {
        const q = query(
          collection(db, "pvp_rooms"),
          where("status", "in", ["waiting", "closed"]),
          limit(30)
        );
        const snap = await getDocs(q);
        this.canNativeList = true;
        snap.forEach((docSnap) => {
          if (docSnap.id !== REGISTRY_DOC_ID) {
            roomMap.set(docSnap.id, docSnap.data() as Record<string, unknown>);
          }
        });
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          this.canNativeList = false;
        } else {
          try {
            handleFirestoreError(err, OperationType.LIST, "pvp_rooms");
          } catch {
            return this.readLocalFallbackRooms();
          }
        }
      }
    }

    try {
      const reg = await this.readRegistryState(db);
      const codesToFetch = reg.codes.filter((c) => !roomMap.has(c));
      if (codesToFetch.length > 0) {
        const snaps = await Promise.all(
          codesToFetch.map(async (code) => {
            try {
              const snap = await this.fetchDocFresh(db, code);
              return { code, snap };
            } catch {
              return { code, snap: null };
            }
          })
        );
        for (const item of snaps) {
          if (item.snap && item.snap.exists()) {
            roomMap.set(
              item.code,
              item.snap.data() as Record<string, unknown>
            );
          } else if (item.snap && !item.snap.exists()) {
            deadCodes.push(item.code);
          }
        }
      }
    } catch {
      // Ignore registry read error if native list succeeded.
    }

    const now = Date.now();
    const results: OnlineRoomSummary[] = [];

    roomMap.forEach((data, code) => {
      if (!data || code === REGISTRY_DOC_ID) return;
      if (isDeletedPayload(data.eventPayload)) {
        deadCodes.push(code);
        return;
      }
      const updatedAt =
        typeof data.updatedAt === "number" ? data.updatedAt : now;
      const ageMs = Math.max(0, now - updatedAt);
      const isStale = ageMs > STALE_ROOM_MS;
      const status = String(data.status ?? "waiting");

      if (status === "connected" && !isStale) {
        return;
      }

      results.push(
        toRoomSummary({
          roomCode: String(data.roomCode ?? code).toUpperCase(),
          status,
          variant: String(data.variant ?? "classic"),
          updatedAt,
          isStale,
        })
      );
    });

    if (deadCodes.length > 0) {
      void this.mutateRegistryCodes(db, (codes) =>
        codes.filter((c) => !deadCodes.includes(c))
      ).catch(() => {});
    }

    results.sort((a, b) => {
      const aJoinable = a.isJoinable ? 1 : 0;
      const bJoinable = b.isJoinable ? 1 : 0;
      if (aJoinable !== bJoinable) return bJoinable - aJoinable;
      return b.updatedAt - a.updatedAt;
    });

    return results;
  }

  async deleteRoom(code: string): Promise<RoomDeleteResult> {
    const cleaned = OnlineP2PService.normalizeRoomCode(code);
    if (cleaned.length !== 6) {
      return { ok: false, message: "Invalid room key." };
    }

    if (this.roomCode === cleaned) {
      this.cleanup(true);
      this.emitStatus(P2PConnectionStatus.disconnected);
    }
    this.removeLocalFallbackRoom(cleaned);

    const db = getDb();
    if (!db) {
      return { ok: true };
    }

    const path = `pvp_rooms/${cleaned}`;
    const roomRef = doc(db, "pvp_rooms", cleaned);

    let snap = null;
    try {
      snap = await this.fetchDocFresh(db, cleaned);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch {
        return { ok: false, message: `Could not delete room ${cleaned}.` };
      }
    }

    if (snap && snap.exists()) {
      const existing = snap.data() as Record<string, unknown>;
      if (!isDeletedPayload(existing.eventPayload)) {
        const updatedAt =
          typeof existing.updatedAt === "number" ? existing.updatedAt : 0;
        const isStale = Math.max(0, Date.now() - updatedAt) > STALE_ROOM_MS;
        if (existing.status === "connected" && !isStale) {
          return {
            ok: false,
            message: `Room ${cleaned} is in an active match and cannot be deleted.`,
          };
        }

        let deletedNatively = false;
        if (this.canNativeDelete !== false) {
          try {
            await deleteDoc(roomRef);
            this.canNativeDelete = true;
            deletedNatively = true;
          } catch (delErr) {
            if (isPermissionDeniedError(delErr)) {
              this.canNativeDelete = false;
            } else {
              try {
                handleFirestoreError(delErr, OperationType.DELETE, path);
              } catch {
                return {
                  ok: false,
                  message: `Could not delete room ${cleaned}.`,
                };
              }
            }
          }
        }

        if (!deletedNatively) {
          const nextSeq =
            (typeof existing.seq === "number" ? existing.seq : 1) + 1;
          try {
            await updateDoc(roomRef, {
              status: "closed",
              lastSenderId: this.sessionId.substring(0, 64),
              seq: nextSeq,
              eventPayload: JSON.stringify({
                type: "room_deleted",
                deleted: true,
              }),
              updatedAt: Date.now(),
            });
          } catch (updErr) {
            try {
              handleFirestoreError(updErr, OperationType.UPDATE, path);
            } catch {
              return {
                ok: false,
                message: `Could not delete room ${cleaned}.`,
              };
            }
          }
        }
      }
    }

    await this.mutateRegistryCodes(db, (codes) =>
      codes.filter((c) => c !== cleaned)
    );
    return { ok: true };
  }

  private setupBroadcastFallback(code: string): void {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      if (this.bc) this.bc.close();
      const channel = new BroadcastChannel(`oxo_room_${code}`);
      this.bc = channel;
      channel.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as Record<string, unknown> | null;
        if (!msg || msg.senderId === this.sessionId) return;
        if (msg.kind === "bc_join" && this.isHost) {
          channel.postMessage({
            kind: "bc_connected",
            senderId: this.sessionId,
            variant: this.currentVariant,
          });
          if (!this.hasEmittedConnected) {
            this.hasEmittedConnected = true;
            this.emitStatus(P2PConnectionStatus.connected);
          }
        } else if (msg.kind === "bc_connected" && !this.isHost) {
          if (!this.hasEmittedConnected) {
            this.hasEmittedConnected = true;
            this.emitStatus(P2PConnectionStatus.connected);
          }
          if (typeof msg.variant === "string") {
            this.emitMessage({
              type: "match_init",
              data: { variant: msg.variant, roomCode: code },
            });
          }
        } else if (msg.kind === "bc_data" && typeof msg.raw === "string") {
          this.handleIncomingRawData(msg.raw);
        } else if (msg.kind === "bc_leave") {
          this.emitStatus(P2PConnectionStatus.peerLeft);
        }
      };
      if (!this.isHost) {
        channel.postMessage({ kind: "bc_join", senderId: this.sessionId });
      }
    } catch {
      // Ignore BroadcastChannel unavailability.
    }
  }

  private handleIncomingRawData(raw: string): void {
    try {
      const parsed = JSON.parse(raw) as {
        type?: unknown;
        data?: unknown;
      };
      if (parsed && typeof parsed.type === "string") {
        this.emitMessage({
          type: parsed.type,
          data:
            parsed.data && typeof parsed.data === "object"
              ? (parsed.data as Record<string, unknown>)
              : {},
        });
      }
    } catch {
      // Ignore malformed payloads.
    }
  }

  private attachFirestoreListener(db: Firestore, code: string): void {
    if (this.firestoreUnsub) {
      try {
        this.firestoreUnsub();
      } catch {
        // Ignore.
      }
      this.firestoreUnsub = null;
    }

    const path = `pvp_rooms/${code}`;
    this.firestoreUnsub = onSnapshot(
      doc(db, "pvp_rooms", code),
      (snapshot) => {
        if (this.roomCode !== code) return;
        if (!snapshot.exists()) {
          this.cleanup(true);
          this.errorMessage = `Room ${code} was deleted.`;
          this.emitStatus(P2PConnectionStatus.error);
          return;
        }
        const data = snapshot.data() as Record<string, unknown>;
        const seq = typeof data.seq === "number" ? data.seq : 0;
        if (seq > this.localSeq) {
          this.localSeq = seq;
        }
        if (isDeletedPayload(data.eventPayload)) {
          this.cleanup(true);
          this.errorMessage = `Room ${code} was deleted.`;
          this.emitStatus(P2PConnectionStatus.error);
          return;
        }
        if (data.status === "closed" && data.lastSenderId !== this.sessionId) {
          this.emitStatus(P2PConnectionStatus.peerLeft);
          return;
        }
        if (data.status === "connected" && data.guestSessionId) {
          if (!this.hasEmittedConnected) {
            this.hasEmittedConnected = true;
            this.emitStatus(P2PConnectionStatus.connected);
          }
        }
        if (
          seq > this.lastSeenSeq &&
          data.lastSenderId !== this.sessionId &&
          typeof data.eventPayload === "string" &&
          data.eventPayload !== "{}"
        ) {
          this.lastSeenSeq = seq;
          this.handleIncomingRawData(data.eventPayload);
        } else if (seq > this.lastSeenSeq) {
          this.lastSeenSeq = seq;
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch (wrapped) {
          console.warn(
            "Firestore room listener warning, keeping fallback active:",
            wrapped
          );
        }
      }
    );
  }

  createRoom(variantName = "classic"): string {
    const code = OnlineP2PService.generateRoomCode();
    this.cleanup(false);
    this.roomCode = code;
    this.isHost = true;
    this.errorMessage = null;
    this.currentVariant = variantName || "classic";
    this.hasEmittedConnected = false;
    this.lastSeenSeq = 1;
    this.localSeq = 1;

    this.upsertLocalFallbackRoom(
      toRoomSummary({
        roomCode: code,
        status: "waiting",
        variant: this.currentVariant,
        updatedAt: Date.now(),
        isStale: false,
      })
    );

    this.setupBroadcastFallback(code);
    this.emitStatus(P2PConnectionStatus.waitingForPeer);

    const db = getDb();
    if (db) {
      const path = `pvp_rooms/${code}`;
      const payload = {
        roomCode: code,
        status: "waiting",
        variant: this.currentVariant.substring(0, 12),
        hostSessionId: this.sessionId.substring(0, 64),
        guestSessionId: "",
        lastSenderId: this.sessionId.substring(0, 64),
        seq: 1,
        eventPayload: "{}",
        updatedAt: Date.now(),
      };

      this.writeChain = this.writeChain
        .then(async () => {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await setDoc(doc(db, "pvp_rooms", code), payload);
              await this.mutateRegistryCodes(db, (codes) => [code, ...codes]);
              if (this.roomCode === code) {
                this.attachFirestoreListener(db, code);
              }
              return;
            } catch (err) {
              if (attempt === 2) {
                handleFirestoreError(err, OperationType.CREATE, path);
              }
              await delay(400 * (attempt + 1));
            }
          }
        })
        .catch((err) => {
          console.warn("Firestore createRoom fallback to broadcast:", err);
        });
    }

    return code;
  }

  setRoomVariant(variantName: string): void {
    this.currentVariant = variantName || "classic";
    if (this.isHost && this.roomCode) {
      const code = this.roomCode;
      this.upsertLocalFallbackRoom(
        toRoomSummary({
          roomCode: code,
          status: "waiting",
          variant: this.currentVariant,
          updatedAt: Date.now(),
          isStale: false,
        })
      );
      const db = getDb();
      if (db) {
        const path = `pvp_rooms/${code}`;
        this.writeChain = this.writeChain
          .then(async () => {
            this.localSeq = Math.max(this.localSeq, this.lastSeenSeq) + 1;
            try {
              await updateDoc(doc(db, "pvp_rooms", code), {
                variant: this.currentVariant.substring(0, 12),
                lastSenderId: this.sessionId.substring(0, 64),
                seq: this.localSeq,
                updatedAt: Date.now(),
              });
            } catch (err) {
              handleFirestoreError(err, OperationType.UPDATE, path);
            }
          })
          .catch(() => {});
      }
    }
  }

  joinRoom(codeInput: string): void {
    const cleaned = OnlineP2PService.normalizeRoomCode(codeInput);
    if (cleaned.length !== 6) {
      this.errorMessage = "Enter a valid 6-character room key";
      this.emitStatus(P2PConnectionStatus.error);
      return;
    }

    this.cleanup(false);
    this.roomCode = cleaned;
    this.isHost = false;
    this.errorMessage = null;
    this.hasEmittedConnected = false;
    this.lastSeenSeq = 0;
    this.localSeq = 1;

    this.setupBroadcastFallback(cleaned);
    this.emitStatus(P2PConnectionStatus.connecting);

    const db = getDb();
    if (!db) return;

    const path = `pvp_rooms/${cleaned}`;
    void (async () => {
      try {
        let snap = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            snap = await this.fetchDocFresh(db, cleaned);
          } catch (err) {
            if (attempt === 3) {
              handleFirestoreError(err, OperationType.GET, path);
            }
          }
          if (snap && snap.exists()) break;
          await delay(500 * (attempt + 1));
        }

        if (this.roomCode !== cleaned) return;

        if (!snap || !snap.exists()) {
          if (!this.hasEmittedConnected) {
            this.errorMessage = `Room ${cleaned} not found. Check the 6-character key.`;
            this.emitStatus(P2PConnectionStatus.error);
          }
          return;
        }

        const existing = snap.data() as Record<string, unknown>;
        if (
          isDeletedPayload(existing.eventPayload) ||
          existing.status === "closed"
        ) {
          this.errorMessage = `Room ${cleaned} is closed or has been deleted.`;
          this.emitStatus(P2PConnectionStatus.error);
          return;
        }
        if (existing.status === "connected") {
          this.errorMessage = `Room ${cleaned} already has an active match.`;
          this.emitStatus(P2PConnectionStatus.error);
          return;
        }

        const nextSeq =
          (typeof existing.seq === "number" ? existing.seq : 1) + 1;
        const joinEvent = JSON.stringify({ type: "guest_ready", data: {} });

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await updateDoc(doc(db, "pvp_rooms", cleaned), {
              status: "connected",
              guestSessionId: this.sessionId.substring(0, 64),
              lastSenderId: this.sessionId.substring(0, 64),
              seq: nextSeq,
              eventPayload: joinEvent.substring(0, 4096),
              updatedAt: Date.now(),
            });
            break;
          } catch (err) {
            if (attempt === 2) {
              handleFirestoreError(err, OperationType.UPDATE, path);
            }
            await delay(350 * (attempt + 1));
          }
        }

        if (this.roomCode !== cleaned) return;
        this.lastSeenSeq = nextSeq;
        this.localSeq = nextSeq;
        this.attachFirestoreListener(db, cleaned);

        if (!this.hasEmittedConnected) {
          this.hasEmittedConnected = true;
          this.emitStatus(P2PConnectionStatus.connected);
        }

        this.emitMessage({
          type: "match_init",
          data: {
            variant: String(existing.variant ?? "classic"),
            roomCode: cleaned,
          },
        });
      } catch {
        if (!this.hasEmittedConnected && this.roomCode === cleaned) {
          this.errorMessage = `Room ${cleaned} not found or expired. Ask host for the 6-character key.`;
          this.emitStatus(P2PConnectionStatus.error);
        }
      }
    })();
  }

  send(type: string, data: Record<string, unknown>): void {
    const rawJson = JSON.stringify({ type, data });
    if (this.bc) {
      try {
        this.bc.postMessage({
          kind: "bc_data",
          senderId: this.sessionId,
          raw: rawJson,
        });
      } catch {
        // Ignore.
      }
    }

    const db = getDb();
    if (db && this.roomCode) {
      const code = this.roomCode;
      const path = `pvp_rooms/${code}`;
      const boundedPayload = rawJson.substring(0, 4096);
      this.writeChain = this.writeChain
        .then(async () => {
          if (this.roomCode !== code) return;
          this.localSeq = Math.max(this.localSeq, this.lastSeenSeq) + 1;
          this.lastSeenSeq = this.localSeq;
          const seqToSend = this.localSeq;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await updateDoc(doc(db, "pvp_rooms", code), {
                lastSenderId: this.sessionId.substring(0, 64),
                seq: seqToSend,
                eventPayload: boundedPayload,
                updatedAt: Date.now(),
              });
              return;
            } catch (err) {
              if (attempt === 2) {
                handleFirestoreError(err, OperationType.UPDATE, path);
              }
              await delay(300 * (attempt + 1));
            }
          }
        })
        .catch((err) => {
          console.warn("Firestore send retry warning:", err);
        });
    }
  }

  disconnect(): void {
    this.cleanup(false);
    this.emitStatus(P2PConnectionStatus.disconnected);
  }

  private cleanup(skipCloseWrite: boolean): void {
    if (this.firestoreUnsub) {
      try {
        this.firestoreUnsub();
      } catch {
        // Ignore.
      }
      this.firestoreUnsub = null;
    }

    const closingRoom = this.roomCode;
    const db = getDb();
    if (!skipCloseWrite && db && closingRoom) {
      const nextSeq = Math.max(this.localSeq, this.lastSeenSeq) + 1;
      void updateDoc(doc(db, "pvp_rooms", closingRoom), {
        status: "closed",
        lastSenderId: this.sessionId.substring(0, 64),
        seq: nextSeq,
        updatedAt: Date.now(),
      }).catch(() => {});
    }

    if (!skipCloseWrite && closingRoom) {
      const existingLocal = this.readLocalFallbackRooms().map((r) =>
        r.roomCode === closingRoom
          ? toRoomSummary({
              ...r,
              status: "closed",
              updatedAt: Date.now(),
            })
          : r
      );
      this.writeLocalFallbackRooms(existingLocal);
    }

    if (this.bc) {
      try {
        this.bc.postMessage({ kind: "bc_leave", senderId: this.sessionId });
        this.bc.close();
      } catch {
        // Ignore.
      }
      this.bc = null;
    }

    this.roomCode = null;
    this.isHost = false;
    this.errorMessage = null;
    this.hasEmittedConnected = false;
    this.lastSeenSeq = 0;
    this.localSeq = 1;
  }

  getInitialRoomFromUrl(): string {
    if (typeof window === "undefined") return "";
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("room");
      return code ? OnlineP2PService.normalizeRoomCode(code) : "";
    } catch {
      return "";
    }
  }

  buildInviteUrl(code: string): string {
    if (typeof window === "undefined") return `?room=${code}`;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("room", code);
      return url.toString();
    } catch {
      return `?room=${code}`;
    }
  }

  clearRoomFromUrl(): void {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("room")) {
        url.searchParams.delete("room");
        window.history.replaceState({}, "", url.toString());
      }
    } catch {
      // Ignore.
    }
  }
}

export const p2pService = new OnlineP2PService();
export { OnlineP2PService };
