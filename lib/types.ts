export enum GameMode {
  vsBot = "vsBot",
  onlineMultiplayer = "onlineMultiplayer",
  ultimateVsBot = "ultimateVsBot",
  ultimateOnlineMultiplayer = "ultimateOnlineMultiplayer",
}

export enum BoardRule {
  classic = "classic",
  fifo = "fifo",
  relocate = "relocate",
}

export enum BotDifficulty {
  easy = "easy",
  medium = "medium",
  hard = "hard",
}

export enum BotGameVariant {
  classic = "classic",
  fifo = "fifo",
  relocate = "relocate",
  ultimate = "ultimate",
}

export enum P2PConnectionStatus {
  disconnected = "disconnected",
  waitingForPeer = "waitingForPeer",
  connecting = "connecting",
  connected = "connected",
  peerLeft = "peerLeft",
  error = "error",
}

export type PlayerSymbol = "X" | "O";

export interface P2PMessage {
  type: string;
  data: Record<string, unknown>;
}

export interface OnlineRoomSummary {
  roomCode: string;
  status: string;
  variant: string;
  updatedAt: number;
  isStale: boolean;
  isJoinable: boolean;
  isUnused: boolean;
}

export interface RoomDeleteResult {
  ok: boolean;
  message?: string;
}

export const BOARD_RULE_META: Record<
  BoardRule,
  { label: string; description: string }
> = {
  [BoardRule.classic]: {
    label: "Classic",
    description: "Standard Tic-Tac-Toe rules",
  },
  [BoardRule.fifo]: {
    label: "3-Piece FIFO",
    description: "Max 3 pieces per player. 4th move evicts oldest piece.",
  },
  [BoardRule.relocate]: {
    label: "3-Piece Relocate",
    description:
      "Max 3 pieces per player. Move any existing marker to an empty field.",
  },
};

export const BOT_DIFFICULTY_META: Record<
  BotDifficulty,
  { label: string; description: string }
> = {
  [BotDifficulty.easy]: {
    label: "Casual",
    description: "Makes occasional mistakes",
  },
  [BotDifficulty.medium]: {
    label: "Balanced",
    description: "A fair challenge",
  },
  [BotDifficulty.hard]: {
    label: "Unbeatable",
    description: "Impossible to defeat",
  },
};

export function variantLabelFromString(rawVariant: string): string {
  switch (rawVariant) {
    case "fifo":
      return "3-Piece FIFO";
    case "relocate":
      return "3-Piece Relocate";
    case "ultimate":
      return "Ultimate 9×9";
    case "classic":
    default:
      return "Classic 3×3";
  }
}
