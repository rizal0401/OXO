"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  Copy,
  Globe,
  Grid3x3,
  Link2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { OnlineP2PService, p2pService } from "../lib/firebase-p2p";
import {
  BOARD_RULE_META,
  BoardRule,
  BOT_DIFFICULTY_META,
  BotDifficulty,
  BotGameVariant,
  OnlineRoomSummary,
  P2PConnectionStatus,
  PlayerSymbol,
  variantLabelFromString,
} from "../lib/types";
import { ThemeToggleButton } from "./theme-context";

interface MenuScreenProps {
  initialPlayerSymbol: PlayerSymbol;
  initialRoomCode?: string | null;
  onClearInitialRoom?: () => void;
  onStartClassicBot: (
    rule: BoardRule,
    difficulty: BotDifficulty,
    playerSymbol: PlayerSymbol
  ) => void;
  onStartUltimateBot: (
    difficulty: BotDifficulty,
    playerSymbol: PlayerSymbol
  ) => void;
  onStartOnlineClassic: (
    rule: BoardRule,
    isHost: boolean,
    roomCode: string
  ) => void;
  onStartOnlineUltimate: (isHost: boolean, roomCode: string) => void;
}

const VARIANT_OPTIONS: Array<{
  id: BotGameVariant;
  label: string;
  shortDesc: string;
}> = [
  {
    id: BotGameVariant.classic,
    label: "Classic 3×3",
    shortDesc: BOARD_RULE_META[BoardRule.classic].description,
  },
  {
    id: BotGameVariant.fifo,
    label: "3-Piece FIFO",
    shortDesc: BOARD_RULE_META[BoardRule.fifo].description,
  },
  {
    id: BotGameVariant.relocate,
    label: "3-Piece Relocate",
    shortDesc: BOARD_RULE_META[BoardRule.relocate].description,
  },
  {
    id: BotGameVariant.ultimate,
    label: "Ultimate 9×9",
    shortDesc: "Win three 3×3 sub-boards in a row to claim the meta-board.",
  },
];

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function variantStringToBoardRule(variant: string): BoardRule {
  if (variant === "fifo") return BoardRule.fifo;
  if (variant === "relocate") return BoardRule.relocate;
  return BoardRule.classic;
}

export default function MenuScreen({
  initialPlayerSymbol,
  initialRoomCode,
  onClearInitialRoom,
  onStartClassicBot,
  onStartUltimateBot,
  onStartOnlineClassic,
  onStartOnlineUltimate,
}: MenuScreenProps) {
  // VS Bot modal state
  const [showBotModal, setShowBotModal] = useState(false);
  const [botVariant, setBotVariant] = useState<BotGameVariant>(
    BotGameVariant.classic
  );
  const [playerSymbol, setPlayerSymbol] =
    useState<PlayerSymbol>(initialPlayerSymbol);
  const [difficulty, setDifficulty] = useState<BotDifficulty>(
    BotDifficulty.medium
  );

  // Online PvP modal state
  const [showOnlineModal, setShowOnlineModal] = useState(false);
  const [onlineTab, setOnlineTab] = useState<"browse" | "create">("browse");
  const [rooms, setRooms] = useState<OnlineRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [clearingUnused, setClearingUnused] = useState(false);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [onlineVariant, setOnlineVariant] = useState<BotGameVariant>(
    BotGameVariant.classic
  );
  const [createdRoomCode, setCreatedRoomCode] = useState<string | null>(null);
  const [p2pStatus, setP2pStatus] = useState<P2PConnectionStatus>(
    P2PConnectionStatus.disconnected
  );
  const [onlineFeedback, setOnlineFeedback] = useState<{
    kind: "error" | "info";
    text: string;
  } | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<"key" | "link" | null>(null);

  const launchedMatchRef = useRef(false);
  const onlineVariantRef = useRef<BotGameVariant>(onlineVariant);
  onlineVariantRef.current = onlineVariant;

  useEffect(() => {
    setPlayerSymbol(initialPlayerSymbol);
  }, [initialPlayerSymbol]);

  const refreshRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const fetched = await p2pService.fetchRooms();
      setRooms(fetched);
    } catch {
      setOnlineFeedback({
        kind: "error",
        text: "Could not refresh rooms right now. Try again in a moment.",
      });
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  const launchOnlineGame = useCallback(
    (variantStr: string, isHost: boolean, code: string) => {
      if (launchedMatchRef.current) return;
      launchedMatchRef.current = true;
      setShowOnlineModal(false);
      setCreatedRoomCode(null);
      if (variantStr === "ultimate") {
        onStartOnlineUltimate(isHost, code);
      } else {
        onStartOnlineClassic(
          variantStringToBoardRule(variantStr),
          isHost,
          code
        );
      }
    },
    [onStartOnlineClassic, onStartOnlineUltimate]
  );

  // Subscribe to P2P status and match_init while Online modal is open
  useEffect(() => {
    if (!showOnlineModal) return;
    launchedMatchRef.current = false;

    const unsubStatus = p2pService.subscribeStatus((status) => {
      setP2pStatus(status);
      if (status === P2PConnectionStatus.error) {
        setOnlineFeedback({
          kind: "error",
          text: p2pService.errorMessage ?? "Connection failed. Please try again.",
        });
      } else if (
        status === P2PConnectionStatus.connected &&
        p2pService.isHost &&
        p2pService.roomCode
      ) {
        const variantStr = onlineVariantRef.current;
        const code = p2pService.roomCode;
        p2pService.send("match_init", {
          variant: variantStr,
          roomCode: code,
        });
        launchOnlineGame(variantStr, true, code);
      }
    });

    const unsubMsg = p2pService.subscribeMessages((msg) => {
      if (msg.type === "match_init" && !p2pService.isHost) {
        const variantStr =
          typeof msg.data.variant === "string" ? msg.data.variant : "classic";
        const code =
          typeof msg.data.roomCode === "string"
            ? msg.data.roomCode
            : p2pService.roomCode ?? "";
        if (code) {
          launchOnlineGame(variantStr, false, code);
        }
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [showOnlineModal, launchOnlineGame]);

  // Auto-open Online PvP and join if URL has ?room=XXXXXX
  useEffect(() => {
    if (!initialRoomCode || initialRoomCode.length !== 6) return;
    setOnlineTab("browse");
    setJoinCodeInput(initialRoomCode);
    setOnlineFeedback({
      kind: "info",
      text: `Joining shared room ${initialRoomCode}...`,
    });
    setShowOnlineModal(true);
    void refreshRooms();
    p2pService.joinRoom(initialRoomCode);
    onClearInitialRoom?.();
  }, [initialRoomCode, onClearInitialRoom, refreshRooms]);

  const openOnlineLobby = useCallback(() => {
    setOnlineTab("browse");
    setOnlineFeedback(null);
    setCreatedRoomCode(null);
    setP2pStatus(P2PConnectionStatus.disconnected);
    setShowOnlineModal(true);
    void refreshRooms();
  }, [refreshRooms]);

  const closeOnlineLobby = useCallback(() => {
    if (!launchedMatchRef.current && p2pService.roomCode) {
      p2pService.disconnect();
    }
    setCreatedRoomCode(null);
    setP2pStatus(P2PConnectionStatus.disconnected);
    setOnlineFeedback(null);
    setShowOnlineModal(false);
  }, []);

  const handleCreateRoom = useCallback(() => {
    setOnlineFeedback(null);
    const code = p2pService.createRoom(onlineVariant);
    setCreatedRoomCode(code);
    void refreshRooms();
  }, [onlineVariant, refreshRooms]);

  const handleSelectOnlineVariant = useCallback(
    (variant: BotGameVariant) => {
      setOnlineVariant(variant);
      if (createdRoomCode && p2pService.isHost) {
        p2pService.setRoomVariant(variant);
      }
    },
    [createdRoomCode]
  );

  const handleJoinRoom = useCallback((rawCode: string) => {
    const cleaned = OnlineP2PService.normalizeRoomCode(rawCode);
    if (cleaned.length !== 6) {
      setOnlineFeedback({
        kind: "error",
        text: "Enter a valid 6-character room key.",
      });
      return;
    }
    setOnlineFeedback({
      kind: "info",
      text: `Connecting to room ${cleaned}...`,
    });
    p2pService.joinRoom(cleaned);
  }, []);

  const handleDeleteRoom = useCallback(
    async (code: string) => {
      setDeletingCode(code);
      setOnlineFeedback(null);
      try {
        const res = await p2pService.deleteRoom(code);
        if (!res.ok) {
          setOnlineFeedback({
            kind: "error",
            text: res.message ?? `Could not delete room ${code}.`,
          });
        } else {
          if (createdRoomCode === code) {
            setCreatedRoomCode(null);
            setP2pStatus(P2PConnectionStatus.disconnected);
          }
          setOnlineFeedback({
            kind: "info",
            text: `Deleted room ${code}.`,
          });
          await refreshRooms();
        }
      } finally {
        setDeletingCode(null);
      }
    },
    [createdRoomCode, refreshRooms]
  );

  const unusedRooms = useMemo(
    () => rooms.filter((r) => r.isUnused),
    [rooms]
  );

  const handleClearUnused = useCallback(async () => {
    if (unusedRooms.length === 0) return;
    setClearingUnused(true);
    setOnlineFeedback(null);
    try {
      let deletedCount = 0;
      for (const room of unusedRooms) {
        const res = await p2pService.deleteRoom(room.roomCode);
        if (res.ok) {
          deletedCount++;
          if (createdRoomCode === room.roomCode) {
            setCreatedRoomCode(null);
            setP2pStatus(P2PConnectionStatus.disconnected);
          }
        }
      }
      setOnlineFeedback({
        kind: "info",
        text:
          deletedCount > 0
            ? `Cleared ${deletedCount} unused ${
                deletedCount === 1 ? "room" : "rooms"
              }.`
            : "No unused rooms could be cleared.",
      });
      await refreshRooms();
    } finally {
      setClearingUnused(false);
    }
  }, [unusedRooms, createdRoomCode, refreshRooms]);

  const handleCopy = useCallback(async (text: string, target: "key" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((prev) => (prev === target ? null : prev));
      }, 1800);
    } catch {
      setOnlineFeedback({
        kind: "error",
        text: "Clipboard access was blocked by the browser.",
      });
    }
  }, []);

  const handleStartBotMatch = useCallback(() => {
    setShowBotModal(false);
    if (botVariant === BotGameVariant.ultimate) {
      onStartUltimateBot(difficulty, playerSymbol);
    } else {
      onStartClassicBot(
        variantStringToBoardRule(botVariant),
        difficulty,
        playerSymbol
      );
    }
  }, [
    botVariant,
    difficulty,
    playerSymbol,
    onStartClassicBot,
    onStartUltimateBot,
  ]);

  const activeBotVariantDesc = useMemo(
    () =>
      VARIANT_OPTIONS.find((v) => v.id === botVariant)?.shortDesc ??
      BOARD_RULE_META[BoardRule.classic].description,
    [botVariant]
  );

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#F4F6FB] text-[#14162B] transition-colors duration-200 dark:bg-[#12121F] dark:text-white">
      {/* Subtle ambient depth glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-24 h-80 w-80 rounded-full bg-[#5548E8]/10 blur-3xl dark:bg-[#6C63FF]/15"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-28 h-80 w-80 rounded-full bg-[#E03E65]/10 blur-3xl dark:bg-[#FF6584]/12"
      />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-5xl flex-col px-5 py-6 sm:px-8 sm:py-8">
        {/* Top bar */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0">
            <Grid3x3 className="h-5 w-5 text-[#5548E8] dark:text-[#6C63FF]" />
            <span>OXO</span>
          </div>
          <ThemeToggleButton />
        </header>

        {/* Hero & Mode Selector */}
        <main className="my-auto flex flex-col items-center py-8 sm:py-12">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: "easeOut" }}
            className="text-center"
          >
            <motion.div
              animate={{ scale: [1, 1.03, 1] }}
              transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
              className="mb-3 flex items-center justify-center gap-3 text-6xl font-black tracking-[0.14em] select-none sm:text-7xl"
            >
              <span className="text-[#E03E65] dark:text-[#FF6584]">O</span>
              <span className="text-[#5548E8] dark:text-[#6C63FF]">X</span>
              <span className="text-[#E03E65] dark:text-[#FF6584]">O</span>
            </motion.div>

            <h1 className="text-2xl font-bold tracking-tight text-balance text-[#14162B] sm:text-3xl dark:text-white">
              Tic Tac Toe, Four Ways to Play
            </h1>
            <p className="mt-2 text-sm text-[#4B516E] sm:text-base dark:text-[#B9BCD2]">
              Classic 3×3 · 3-Piece FIFO · 3-Piece Relocate · Ultimate 9×9
            </p>
          </motion.div>

          {/* Mode Selection Cards */}
          <div className="mt-10 grid w-full max-w-3xl grid-cols-1 gap-5 md:grid-cols-2">
            {/* VS Bot Card */}
            <motion.button
              type="button"
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.16 }}
              onClick={() => setShowBotModal(true)}
              className="group flex flex-col justify-between rounded-2xl border border-[#D8DFEE] bg-white p-6 text-left shadow-sm transition-colors hover:border-[#5548E8]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5548E8] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:hover:border-[#6C63FF]/70"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#5548E8]/10 text-[#5548E8] dark:bg-[#6C63FF]/15 dark:text-[#6C63FF]">
                    <Bot className="h-6 w-6" />
                  </div>
                  <ArrowRight className="h-5 w-5 text-[#6B728E] transition-transform duration-150 group-hover:translate-x-1 group-hover:text-[#5548E8] dark:text-[#8E93B0] dark:group-hover:text-[#6C63FF]" />
                </div>
                <h2 className="mt-5 text-xl font-bold text-[#14162B] dark:text-white">
                  VS Bot
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4B516E] dark:text-[#B9BCD2]">
                  Challenge the AI across Classic, 3-Piece FIFO, 3-Piece
                  Relocate, or Ultimate 9×9 with Casual, Balanced, and
                  Unbeatable skill levels.
                </p>
              </div>
              <div className="mt-6 flex items-center gap-2 text-xs font-medium text-[#5548E8] dark:text-[#8A83FF]">
                <span>Single Player</span>
                <span aria-hidden="true">·</span>
                <span>Alternating Turn Order</span>
              </div>
            </motion.button>

            {/* Online PvP Card */}
            <motion.button
              type="button"
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.16 }}
              onClick={openOnlineLobby}
              className="group flex flex-col justify-between rounded-2xl border border-[#D8DFEE] bg-white p-6 text-left shadow-sm transition-colors hover:border-[#008BA3]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008BA3] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:hover:border-[#00E5FF]/60"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#008BA3]/10 text-[#008BA3] dark:bg-[#00E5FF]/15 dark:text-[#00E5FF]">
                    <Globe className="h-6 w-6" />
                  </div>
                  <ArrowRight className="h-5 w-5 text-[#6B728E] transition-transform duration-150 group-hover:translate-x-1 group-hover:text-[#008BA3] dark:text-[#8E93B0] dark:group-hover:text-[#00E5FF]" />
                </div>
                <h2 className="mt-5 text-xl font-bold text-[#14162B] dark:text-white">
                  Online PvP
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4B516E] dark:text-[#B9BCD2]">
                  Browse open rooms, share a 6-character room key or invite
                  link, and play live head-to-head matches with zero sign-in
                  required.
                </p>
              </div>
              <div className="mt-6 flex items-center gap-2 text-xs font-medium text-[#008BA3] dark:text-[#00E5FF]">
                <span>Room Browser</span>
                <span aria-hidden="true">·</span>
                <span>Instant Live Sync</span>
              </div>
            </motion.button>
          </div>

          {/* Clean Hairline Rules Reference */}
          <div className="mt-10 grid w-full max-w-3xl grid-cols-1 gap-4 border-t border-[#D8DFEE] pt-6 text-left sm:grid-cols-2 lg:grid-cols-4 dark:border-[#2E2E45]">
            {VARIANT_OPTIONS.map((variant) => (
              <div key={variant.id} className="space-y-1">
                <p className="text-sm font-semibold text-[#14162B] dark:text-white">
                  {variant.label}
                </p>
                <p className="text-xs leading-relaxed text-[#6B728E] dark:text-[#8E93B0]">
                  {variant.shortDesc}
                </p>
              </div>
            ))}
          </div>
        </main>
      </div>

      {/* VS Bot Settings Modal */}
      <AnimatePresence>
        {showBotModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setShowBotModal(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#14162B]/45 p-4 backdrop-blur-xs dark:bg-black/65"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-[#D8DFEE] bg-white p-6 shadow-xl dark:border-[#2E2E45] dark:bg-[#1E1E30]"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#14162B] dark:text-white">
                    VS Bot Settings
                  </h2>
                  <p className="text-xs text-[#6B728E] dark:text-[#8E93B0]">
                    Choose board rules, turn order, and AI difficulty
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBotModal(false)}
                  aria-label="Close VS Bot Settings"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#6B728E] transition-colors hover:bg-[#EEF2FA] hover:text-[#14162B] dark:text-[#8E93B0] dark:hover:bg-[#272740] dark:hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Game Variant */}
              <div className="mt-5">
                <label className="text-xs font-semibold text-[#4B516E] dark:text-[#B9BCD2]">
                  Game Mode
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {VARIANT_OPTIONS.map((opt) => {
                    const active = botVariant === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBotVariant(opt.id)}
                        className={`rounded-xl border px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? opt.id === BotGameVariant.ultimate
                              ? "border-[#16A34A] bg-[#16A34A]/10 text-[#16A34A] dark:border-[#00E676] dark:bg-[#00E676]/15 dark:text-[#00E676]"
                              : "border-[#5548E8] bg-[#5548E8]/10 text-[#5548E8] dark:border-[#6C63FF] dark:bg-[#6C63FF]/15 dark:text-[#A39DFF]"
                            : "border-[#D8DFEE] bg-[#F4F6FB] text-[#4B516E] hover:border-[#B6C2DC] dark:border-[#2E2E45] dark:bg-[#161626] dark:text-[#B9BCD2] dark:hover:border-[#414163]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-[#6B728E] dark:text-[#8E93B0]">
                  {activeBotVariantDesc}
                </p>
              </div>

              {/* Play Order */}
              <div className="mt-5">
                <label className="text-xs font-semibold text-[#4B516E] dark:text-[#B9BCD2]">
                  Turn Order
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPlayerSymbol("X")}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                      playerSymbol === "X"
                        ? "border-[#5548E8] bg-[#5548E8]/10 text-[#5548E8] dark:border-[#6C63FF] dark:bg-[#6C63FF]/15 dark:text-[#A39DFF]"
                        : "border-[#D8DFEE] bg-[#F4F6FB] text-[#4B516E] hover:border-[#B6C2DC] dark:border-[#2E2E45] dark:bg-[#161626] dark:text-[#B9BCD2]"
                    }`}
                  >
                    Play 1st (X)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlayerSymbol("O")}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                      playerSymbol === "O"
                        ? "border-[#E03E65] bg-[#E03E65]/10 text-[#E03E65] dark:border-[#FF6584] dark:bg-[#FF6584]/15 dark:text-[#FF8AA2]"
                        : "border-[#D8DFEE] bg-[#F4F6FB] text-[#4B516E] hover:border-[#B6C2DC] dark:border-[#2E2E45] dark:bg-[#161626] dark:text-[#B9BCD2]"
                    }`}
                  >
                    Play 2nd (O)
                  </button>
                </div>
              </div>

              {/* Difficulty */}
              <div className="mt-5">
                <label className="text-xs font-semibold text-[#4B516E] dark:text-[#B9BCD2]">
                  Bot Difficulty
                </label>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      BotDifficulty.easy,
                      BotDifficulty.medium,
                      BotDifficulty.hard,
                    ] as const
                  ).map((level) => {
                    const active = difficulty === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setDifficulty(level)}
                        className={`rounded-xl border px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? "border-[#5548E8] bg-[#5548E8] text-white dark:border-[#6C63FF] dark:bg-[#6C63FF]"
                            : "border-[#D8DFEE] bg-[#F4F6FB] text-[#4B516E] hover:border-[#B6C2DC] dark:border-[#2E2E45] dark:bg-[#161626] dark:text-[#B9BCD2]"
                        }`}
                      >
                        {BOT_DIFFICULTY_META[level].label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-[#6B728E] dark:text-[#8E93B0]">
                  {BOT_DIFFICULTY_META[difficulty].description}
                </p>
              </div>

              <button
                type="button"
                onClick={handleStartBotMatch}
                className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#5548E8] px-5 text-sm font-bold text-white transition-colors hover:bg-[#4639D6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5548E8] dark:bg-[#6C63FF] dark:hover:bg-[#5B52EE]"
              >
                <Play className="h-4 w-4" />
                <span>Start Match</span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Online PvP Room Browser / Create Room Modal */}
      <AnimatePresence>
        {showOnlineModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={closeOnlineLobby}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#14162B]/45 p-4 backdrop-blur-xs dark:bg-black/65"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-2xl border border-[#D8DFEE] bg-white p-6 shadow-xl dark:border-[#2E2E45] dark:bg-[#1E1E30]"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#14162B] dark:text-white">
                    Online PvP Lobby
                  </h2>
                  <p className="text-xs text-[#6B728E] dark:text-[#8E93B0]">
                    Join an open room or host a new match with a 6-character key
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeOnlineLobby}
                  aria-label="Close Online PvP Lobby"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#6B728E] transition-colors hover:bg-[#EEF2FA] hover:text-[#14162B] dark:text-[#8E93B0] dark:hover:bg-[#272740] dark:hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Segmented Tabs */}
              <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2FA] p-1 dark:bg-[#161626]">
                <button
                  type="button"
                  onClick={() => {
                    setOnlineTab("browse");
                    void refreshRooms();
                  }}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                    onlineTab === "browse"
                      ? "bg-white text-[#14162B] shadow-xs dark:bg-[#26263D] dark:text-white"
                      : "text-[#4B516E] hover:text-[#14162B] dark:text-[#8E93B0] dark:hover:text-white"
                  }`}
                >
                  Browse Rooms
                </button>
                <button
                  type="button"
                  onClick={() => setOnlineTab("create")}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                    onlineTab === "create"
                      ? "bg-white text-[#14162B] shadow-xs dark:bg-[#26263D] dark:text-white"
                      : "text-[#4B516E] hover:text-[#14162B] dark:text-[#8E93B0] dark:hover:text-white"
                  }`}
                >
                  Create Room
                </button>
              </div>

              {/* Status / Error Feedback */}
              {onlineFeedback && (
                <div
                  className={`mt-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                    onlineFeedback.kind === "error"
                      ? "border-[#E03E65]/30 bg-[#E03E65]/10 text-[#C4254D] dark:border-[#FF6584]/30 dark:bg-[#FF6584]/15 dark:text-[#FF8AA2]"
                      : "border-[#008BA3]/30 bg-[#008BA3]/10 text-[#007185] dark:border-[#00E5FF]/30 dark:bg-[#00E5FF]/10 dark:text-[#7CEEFF]"
                  }`}
                >
                  {p2pStatus === P2PConnectionStatus.connecting && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  )}
                  <span>{onlineFeedback.text}</span>
                </div>
              )}

              {/* Tab Body */}
              {onlineTab === "browse" ? (
                <div className="mt-4 flex min-h-0 flex-1 flex-col">
                  {/* Direct Key Join Bar */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleJoinRoom(joinCodeInput);
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={joinCodeInput}
                      maxLength={6}
                      onChange={(e) =>
                        setJoinCodeInput(
                          OnlineP2PService.normalizeRoomCode(e.target.value)
                        )
                      }
                      placeholder="6-char room key"
                      aria-label="Enter 6-character room key"
                      className="h-11 flex-1 rounded-xl border border-[#D8DFEE] bg-[#F4F6FB] px-3.5 font-mono text-sm font-semibold tracking-widest text-[#14162B] uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case placeholder:text-[#7D85A1] focus:border-[#008BA3] focus:outline-none dark:border-[#2E2E45] dark:bg-[#161626] dark:text-white dark:focus:border-[#00E5FF]"
                    />
                    <button
                      type="submit"
                      disabled={p2pStatus === P2PConnectionStatus.connecting}
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#008BA3] px-4 text-sm font-bold text-white whitespace-nowrap transition-colors hover:bg-[#00758A] disabled:opacity-50 dark:bg-[#00E5FF] dark:text-[#12121F] dark:hover:bg-[#33ECFF]"
                    >
                      {p2pStatus === P2PConnectionStatus.connecting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <span>Join Key</span>
                      )}
                    </button>
                  </form>

                  {/* Room List Controls */}
                  <div className="mt-5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#6B728E] dark:text-[#8E93B0]">
                      <span className="font-semibold text-[#14162B] dark:text-white">
                        Available &amp; Unused Rooms
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {rooms.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {unusedRooms.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearUnused}
                          disabled={clearingUnused}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E03E65]/30 px-2.5 text-xs font-semibold text-[#C4254D] whitespace-nowrap transition-colors hover:bg-[#E03E65]/10 disabled:opacity-50 dark:border-[#FF6584]/35 dark:text-[#FF8AA2] dark:hover:bg-[#FF6584]/15"
                        >
                          {clearingUnused ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          <span>Clear Unused</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void refreshRooms()}
                        disabled={loadingRooms}
                        aria-label="Refresh room list"
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8DFEE] px-2.5 text-xs font-semibold text-[#4B516E] whitespace-nowrap transition-colors hover:bg-[#EEF2FA] disabled:opacity-50 dark:border-[#2E2E45] dark:text-[#B9BCD2] dark:hover:bg-[#272740]"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            loadingRooms ? "animate-spin" : ""
                          }`}
                        />
                        <span>Refresh</span>
                      </button>
                    </div>
                  </div>

                  {/* Rooms Scrollable List */}
                  <div className="mt-3 min-h-[180px] flex-1 space-y-2 overflow-y-auto pr-0.5">
                    {loadingRooms && rooms.length === 0 ? (
                      <div className="flex h-40 flex-col items-center justify-center gap-2 text-sm text-[#6B728E] dark:text-[#8E93B0]">
                        <Loader2 className="h-5 w-5 animate-spin text-[#008BA3] dark:text-[#00E5FF]" />
                        <span>Loading rooms from database...</span>
                      </div>
                    ) : rooms.length === 0 ? (
                      <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#D8DFEE] px-4 text-center dark:border-[#2E2E45]">
                        <p className="text-sm font-semibold text-[#14162B] dark:text-white">
                          No rooms found
                        </p>
                        <p className="text-xs text-[#6B728E] dark:text-[#8E93B0]">
                          Switch to Create Room to host a new match and share
                          your room key.
                        </p>
                      </div>
                    ) : (
                      rooms.map((room) => {
                        const statusLabel = room.isJoinable
                          ? "Waiting"
                          : room.status === "closed"
                          ? "Unused · Closed"
                          : "Unused · Idle";
                        const statusTone = room.isJoinable
                          ? "text-[#16A34A] dark:text-[#00E676]"
                          : "text-[#B45309] dark:text-[#FBBF24]";
                        const isDeleting = deletingCode === room.roomCode;

                        return (
                          <div
                            key={room.roomCode}
                            className="flex items-center justify-between gap-3 rounded-xl border border-[#D8DFEE] bg-[#F4F6FB] px-3.5 py-3 dark:border-[#2E2E45] dark:bg-[#161626]"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2.5">
                                <span className="font-mono text-sm font-bold tracking-widest text-[#14162B] dark:text-white">
                                  {room.roomCode}
                                </span>
                                <span
                                  className={`text-xs font-semibold ${statusTone}`}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 text-xs text-[#6B728E] dark:text-[#8E93B0]">
                                <span className="truncate">
                                  {variantLabelFromString(room.variant)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="whitespace-nowrap">
                                  {formatRelativeTime(room.updatedAt)}
                                </span>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {room.isJoinable && (
                                <button
                                  type="button"
                                  onClick={() => handleJoinRoom(room.roomCode)}
                                  disabled={
                                    p2pStatus ===
                                    P2PConnectionStatus.connecting
                                  }
                                  className="inline-flex h-9 items-center justify-center rounded-lg bg-[#008BA3] px-3 text-xs font-bold text-white whitespace-nowrap transition-colors hover:bg-[#00758A] disabled:opacity-50 dark:bg-[#00E5FF] dark:text-[#12121F] dark:hover:bg-[#33ECFF]"
                                >
                                  Join
                                </button>
                              )}
                              {room.isUnused && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDeleteRoom(room.roomCode)
                                  }
                                  disabled={isDeleting}
                                  aria-label={`Delete room ${room.roomCode}`}
                                  title="Delete unused room"
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D8DFEE] text-[#C4254D] transition-colors hover:border-[#E03E65]/40 hover:bg-[#E03E65]/10 disabled:opacity-50 dark:border-[#2E2E45] dark:text-[#FF8AA2] dark:hover:border-[#FF6584]/40 dark:hover:bg-[#FF6584]/15"
                                >
                                  {isDeleting ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-4 w-4" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                /* Create Room Tab */
                <div className="mt-4 space-y-5">
                  <div>
                    <label className="text-xs font-semibold text-[#4B516E] dark:text-[#B9BCD2]">
                      Match Mode
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {VARIANT_OPTIONS.map((opt) => {
                        const active = onlineVariant === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectOnlineVariant(opt.id)}
                            className={`rounded-xl border px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                              active
                                ? "border-[#008BA3] bg-[#008BA3]/10 text-[#007185] dark:border-[#00E5FF] dark:bg-[#00E5FF]/15 dark:text-[#00E5FF]"
                                : "border-[#D8DFEE] bg-[#F4F6FB] text-[#4B516E] hover:border-[#B6C2DC] dark:border-[#2E2E45] dark:bg-[#161626] dark:text-[#B9BCD2]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {!createdRoomCode ? (
                    <div className="rounded-xl border border-[#D8DFEE] bg-[#F4F6FB] p-5 text-center dark:border-[#2E2E45] dark:bg-[#161626]">
                      <p className="text-sm font-semibold text-[#14162B] dark:text-white">
                        Ready to Host
                      </p>
                      <p className="mt-1 text-xs text-[#6B728E] dark:text-[#8E93B0]">
                        Rooms are only created when you click below. You will
                        play first as X.
                      </p>
                      <button
                        type="button"
                        onClick={handleCreateRoom}
                        className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#008BA3] px-5 text-sm font-bold text-white transition-colors hover:bg-[#00758A] dark:bg-[#00E5FF] dark:text-[#12121F] dark:hover:bg-[#33ECFF]"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Create New Room</span>
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#008BA3]/40 bg-[#F4F6FB] p-5 text-center dark:border-[#00E5FF]/35 dark:bg-[#161626]">
                      <p className="text-xs font-medium text-[#6B728E] dark:text-[#8E93B0]">
                        Share this room key with your opponent
                      </p>
                      <div className="mt-2 font-mono text-3xl font-extrabold tracking-[0.25em] text-[#14162B] select-all dark:text-white">
                        {createdRoomCode}
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopy(createdRoomCode, "key")}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#D8DFEE] bg-white px-3 text-xs font-semibold text-[#14162B] whitespace-nowrap transition-colors hover:bg-[#EEF2FA] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:text-white dark:hover:bg-[#272740]"
                        >
                          {copiedTarget === "key" ? (
                            <Check className="h-4 w-4 text-[#16A34A] dark:text-[#00E676]" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                          <span>
                            {copiedTarget === "key" ? "Copied Key" : "Copy Key"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              p2pService.buildInviteUrl(createdRoomCode),
                              "link"
                            )
                          }
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#D8DFEE] bg-white px-3 text-xs font-semibold text-[#14162B] whitespace-nowrap transition-colors hover:bg-[#EEF2FA] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:text-white dark:hover:bg-[#272740]"
                        >
                          {copiedTarget === "link" ? (
                            <Check className="h-4 w-4 text-[#16A34A] dark:text-[#00E676]" />
                          ) : (
                            <Link2 className="h-4 w-4" />
                          )}
                          <span>
                            {copiedTarget === "link"
                              ? "Copied Link"
                              : "Copy Invite Link"}
                          </span>
                        </button>
                      </div>

                      <div className="mt-4 flex items-center justify-center gap-2 text-xs font-medium text-[#008BA3] dark:text-[#00E5FF]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Waiting for opponent to join...</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteRoom(createdRoomCode)}
                        disabled={deletingCode === createdRoomCode}
                        className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E03E65]/35 text-xs font-semibold text-[#C4254D] transition-colors hover:bg-[#E03E65]/10 disabled:opacity-50 dark:border-[#FF6584]/35 dark:text-[#FF8AA2] dark:hover:bg-[#FF6584]/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete Unused Room</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
