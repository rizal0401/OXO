"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Loader2,
  RotateCcw,
  Trophy,
  WifiOff,
} from "lucide-react";
import { motion } from "motion/react";
import { p2pService } from "../lib/firebase-p2p";
import { GameLogic } from "../lib/game-logic";
import {
  loadScores,
  resetScores,
  saveScores,
  SCORE_BUCKETS,
} from "../lib/score-storage";
import {
  BOARD_RULE_META,
  BoardRule,
  BOT_DIFFICULTY_META,
  BotDifficulty,
  GameMode,
  P2PConnectionStatus,
  PlayerSymbol,
} from "../lib/types";
import { ThemeToggleButton } from "./theme-context";

interface GameScreenProps {
  mode: GameMode.vsBot | GameMode.onlineMultiplayer;
  initialRule: BoardRule;
  difficulty: BotDifficulty;
  initialPlayerSymbol: PlayerSymbol;
  isOnlineHost?: boolean;
  roomCode?: string;
  onBack: (nextBotPlayerSymbol?: PlayerSymbol) => void;
}

const RULES_ORDER: BoardRule[] = [
  BoardRule.classic,
  BoardRule.fifo,
  BoardRule.relocate,
];

export default function GameScreen({
  mode,
  initialRule,
  difficulty,
  initialPlayerSymbol,
  isOnlineHost = true,
  roomCode = "",
  onBack,
}: GameScreenProps) {
  const isOnline = mode === GameMode.onlineMultiplayer;
  const scoreBucket = isOnline
    ? SCORE_BUCKETS.classicOnline
    : SCORE_BUCKETS.classicBot;

  const logicRef = useRef<GameLogic>(new GameLogic(initialRule));
  const [tick, setTick] = useState(0);
  const [humanSymbol, setHumanSymbol] = useState<PlayerSymbol>(
    isOnline ? (isOnlineHost ? "X" : "O") : initialPlayerSymbol
  );
  const [scores, setScores] = useState({ left: 0, right: 0, draw: 0 });
  const [isBotThinking, setIsBotThinking] = useState(false);
  const [peerDisconnected, setPeerDisconnected] = useState(false);
  const [drawShakeKey, setDrawShakeKey] = useState(0);

  const botTimerRef = useRef<number | null>(null);
  const roundScoredRef = useRef(false);
  const matchCompletedOnceRef = useRef(false);
  const humanSymbolRef = useRef<PlayerSymbol>(humanSymbol);
  humanSymbolRef.current = humanSymbol;

  const botSymbol: PlayerSymbol = humanSymbol === "X" ? "O" : "X";

  const bump = useCallback(() => {
    setTick((t) => t + 1);
  }, []);

  // Load persisted scores on mount
  useEffect(() => {
    setScores(loadScores(scoreBucket));
  }, [scoreBucket]);

  const recordOutcomeIfFinished = useCallback(() => {
    const logic = logicRef.current;
    if (!logic.isGameOver || roundScoredRef.current) return;
    roundScoredRef.current = true;
    matchCompletedOnceRef.current = true;

    if (logic.isDraw) {
      setDrawShakeKey((k) => k + 1);
    }

    setScores((prev) => {
      const next = { ...prev };
      if (logic.isDraw) {
        next.draw += 1;
      } else if (isOnline) {
        if (logic.winner === "X") next.left += 1;
        else if (logic.winner === "O") next.right += 1;
      } else {
        if (logic.winner === humanSymbolRef.current) next.left += 1;
        else next.right += 1;
      }
      saveScores(scoreBucket, next);
      return next;
    });
  }, [isOnline, scoreBucket]);

  const clearBotTimer = useCallback(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    setIsBotThinking(false);
  }, []);

  const scheduleBotMoveIfNeeded = useCallback(() => {
    if (isOnline) return;
    const logic = logicRef.current;
    const aiSymbol: PlayerSymbol = humanSymbolRef.current === "X" ? "O" : "X";
    if (logic.isGameOver || logic.currentPlayer !== aiSymbol) {
      clearBotTimer();
      return;
    }

    clearBotTimer();
    setIsBotThinking(true);
    botTimerRef.current = window.setTimeout(() => {
      botTimerRef.current = null;
      const g = logicRef.current;
      const currentBot: PlayerSymbol =
        humanSymbolRef.current === "X" ? "O" : "X";
      if (g.isGameOver || g.currentPlayer !== currentBot) {
        setIsBotThinking(false);
        return;
      }

      if (g.rule === BoardRule.relocate && g.pieceCount(currentBot) >= 3) {
        const move = g.getBotRelocateMove(difficulty, currentBot);
        if (move) {
          g.movePiece(move.from, move.to);
        }
      } else {
        const moveIdx = g.getBotMove(difficulty, currentBot);
        if (moveIdx >= 0) {
          g.play(moveIdx);
        }
      }

      setIsBotThinking(false);
      recordOutcomeIfFinished();
      bump();
    }, 450);
  }, [isOnline, difficulty, clearBotTimer, recordOutcomeIfFinished, bump]);

  // Trigger bot opening move if bot is X
  useEffect(() => {
    scheduleBotMoveIfNeeded();
    return () => clearBotTimer();
  }, [scheduleBotMoveIfNeeded, clearBotTimer, humanSymbol]);

  // Online PvP listeners
  useEffect(() => {
    if (!isOnline) return;

    const unsubStatus = p2pService.subscribeStatus((status) => {
      if (
        status === P2PConnectionStatus.peerLeft ||
        status === P2PConnectionStatus.disconnected ||
        status === P2PConnectionStatus.error
      ) {
        setPeerDisconnected(true);
      }
    });

    const unsubMsg = p2pService.subscribeMessages((msg) => {
      const g = logicRef.current;
      if (msg.type === "cell_tap" && typeof msg.data.index === "number") {
        g.play(Math.trunc(msg.data.index));
        recordOutcomeIfFinished();
        bump();
      } else if (
        msg.type === "relocate_move" &&
        typeof msg.data.from === "number" &&
        typeof msg.data.to === "number"
      ) {
        g.movePiece(Math.trunc(msg.data.from), Math.trunc(msg.data.to));
        recordOutcomeIfFinished();
        bump();
      } else if (
        msg.type === "state_sync" &&
        msg.data.state &&
        typeof msg.data.state === "object"
      ) {
        g.applySyncMap(msg.data.state as Record<string, unknown>);
        recordOutcomeIfFinished();
        bump();
      } else if (msg.type === "rematch") {
        g.reset();
        roundScoredRef.current = false;
        bump();
      } else if (msg.type === "switch_rule" && typeof msg.data.rule === "string") {
        const nextRule =
          msg.data.rule === BoardRule.fifo
            ? BoardRule.fifo
            : msg.data.rule === BoardRule.relocate
            ? BoardRule.relocate
            : BoardRule.classic;
        g.switchRule(nextRule);
        roundScoredRef.current = false;
        bump();
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [isOnline, recordOutcomeIfFinished, bump]);

  const handleCellClick = useCallback(
    (index: number) => {
      const g = logicRef.current;
      if (g.isGameOver) return;

      if (isOnline) {
        if (peerDisconnected || g.currentPlayer !== humanSymbol) return;
      } else {
        if (isBotThinking || g.currentPlayer !== humanSymbol) return;
      }

      if (!g.canPlay(index)) return;

      // Capture relocate move intent before mutating
      const isRelocateComplete =
        g.rule === BoardRule.relocate &&
        g.pieceCount(g.currentPlayer) >= 3 &&
        g.selectedPiece !== null &&
        g.board[index] === null;
      const relocateFrom = g.selectedPiece;

      g.play(index);
      recordOutcomeIfFinished();
      bump();

      if (isOnline) {
        if (isRelocateComplete && relocateFrom !== null) {
          p2pService.send("relocate_move", { from: relocateFrom, to: index });
        } else {
          p2pService.send("cell_tap", { index });
        }
        p2pService.send("state_sync", {
          state: g.toSyncMap() as unknown as Record<string, unknown>,
        });
      } else {
        scheduleBotMoveIfNeeded();
      }
    },
    [
      isOnline,
      peerDisconnected,
      humanSymbol,
      isBotThinking,
      recordOutcomeIfFinished,
      bump,
      scheduleBotMoveIfNeeded,
    ]
  );

  const handleRuleSwitch = useCallback(
    (nextRule: BoardRule) => {
      if (logicRef.current.rule === nextRule) return;
      clearBotTimer();
      logicRef.current.switchRule(nextRule);
      roundScoredRef.current = false;
      bump();

      if (isOnline) {
        p2pService.send("switch_rule", { rule: nextRule });
      } else {
        scheduleBotMoveIfNeeded();
      }
    },
    [clearBotTimer, bump, isOnline, scheduleBotMoveIfNeeded]
  );

  const handleNewGame = useCallback(() => {
    clearBotTimer();
    const wasOver = logicRef.current.isGameOver;
    logicRef.current.reset();
    roundScoredRef.current = false;

    if (isOnline) {
      p2pService.send("rematch", {});
      bump();
    } else if (wasOver) {
      // Alternate who goes first after a finished match against the bot
      setHumanSymbol((prev) => (prev === "X" ? "O" : "X"));
      bump();
    } else {
      bump();
      scheduleBotMoveIfNeeded();
    }
  }, [clearBotTimer, isOnline, bump, scheduleBotMoveIfNeeded]);

  const handleResetScores = useCallback(() => {
    resetScores(scoreBucket);
    setScores({ left: 0, right: 0, draw: 0 });
  }, [scoreBucket]);

  const handleBack = useCallback(() => {
    clearBotTimer();
    if (isOnline) {
      p2pService.disconnect();
      onBack();
    } else {
      const nextSymbol: PlayerSymbol = matchCompletedOnceRef.current
        ? humanSymbolRef.current === "X"
          ? "O"
          : "X"
        : humanSymbolRef.current;
      onBack(nextSymbol);
    }
  }, [clearBotTimer, isOnline, onBack]);

  // Read current snapshot (re-evaluated whenever tick changes)
  void tick;
  const g = logicRef.current;
  const isRelocateMovingPhase =
    g.rule === BoardRule.relocate &&
    !g.isGameOver &&
    g.pieceCount(g.currentPlayer) >= 3;
  const isFifoEvictWarning =
    g.rule === BoardRule.fifo &&
    !g.isGameOver &&
    g.activeQueue.length >= 3;

  const isLocalTurn = !g.isGameOver && g.currentPlayer === humanSymbol;

  const leftLabel = isOnline
    ? isOnlineHost
      ? "You (X)"
      : "Host (X)"
    : `You (${humanSymbol})`;
  const rightLabel = isOnline
    ? isOnlineHost
      ? "Guest (O)"
      : "You (O)"
    : `Bot (${botSymbol})`;

  const winnerHeading = (() => {
    if (g.isDraw) return "Match Drawn";
    if (!g.winner) return "";
    if (isOnline) {
      return g.winner === humanSymbol ? "You Win!" : "Opponent Wins";
    }
    return g.winner === humanSymbol ? "You Win!" : "Bot Wins";
  })();

  const turnGuidance = (() => {
    if (peerDisconnected) return "Opponent left the room";
    if (g.isGameOver) return winnerHeading;
    if (!isLocalTurn) {
      return isOnline ? "Waiting for opponent..." : "Bot is thinking...";
    }
    if (isRelocateMovingPhase) {
      return g.selectedPiece !== null
        ? "Tap any empty cell to move your piece"
        : "Select one of your 3 pieces to relocate";
    }
    if (isFifoEvictWarning) {
      return "Your turn — placing a piece removes your oldest mark";
    }
    return `Your turn (${humanSymbol})`;
  })();

  return (
    <div className="min-h-screen w-full bg-[#F4F6FB] text-[#14162B] transition-colors duration-200 dark:bg-[#12121F] dark:text-white">
      <div className="mx-auto flex min-h-screen max-w-xl flex-col px-4 py-5 sm:px-6 sm:py-7">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#D8DFEE] bg-white px-3.5 text-sm font-semibold text-[#14162B] whitespace-nowrap transition-colors hover:bg-[#EEF2FA] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:text-white dark:hover:bg-[#272740]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Menu</span>
          </button>

          <div className="min-w-0 text-center">
            <h1 className="text-base font-extrabold tracking-tight text-[#14162B] dark:text-white">
              OXO
            </h1>
            <p className="truncate text-xs text-[#6B728E] dark:text-[#8E93B0]">
              {isOnline
                ? `Online PvP · Room ${roomCode}`
                : `VS Bot · ${BOT_DIFFICULTY_META[difficulty].label}`}
            </p>
          </div>

          <ThemeToggleButton />
        </header>

        {/* Rule Switcher */}
        <div className="mt-5 grid grid-cols-3 gap-1 rounded-xl border border-[#D8DFEE] bg-[#EEF2FA] p-1 dark:border-[#2E2E45] dark:bg-[#1A1A2B]">
          {RULES_ORDER.map((rule) => {
            const active = g.rule === rule;
            return (
              <button
                key={rule}
                type="button"
                onClick={() => handleRuleSwitch(rule)}
                className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors sm:text-sm ${
                  active
                    ? "bg-white text-[#14162B] shadow-xs dark:bg-[#292942] dark:text-white"
                    : "text-[#4B516E] hover:text-[#14162B] dark:text-[#8E93B0] dark:hover:text-white"
                }`}
              >
                {BOARD_RULE_META[rule].label}
              </button>
            );
          })}
        </div>

        {/* Scoreboard */}
        <section
          aria-label="Match scoreboard"
          className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-[#D8DFEE] bg-white px-4 py-3.5 dark:border-[#2E2E45] dark:bg-[#1E1E30]"
        >
          <div className="grid flex-1 grid-cols-3 divide-x divide-[#D8DFEE] text-center dark:divide-[#2E2E45]">
            <div className="px-2">
              <p className="truncate text-xs font-semibold text-[#5548E8] dark:text-[#8A83FF]">
                {leftLabel}
              </p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-[#14162B] dark:text-white">
                {scores.left}
              </p>
            </div>
            <div className="px-2">
              <p className="truncate text-xs font-semibold text-[#6B728E] dark:text-[#8E93B0]">
                Draws
              </p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-[#14162B] dark:text-white">
                {scores.draw}
              </p>
            </div>
            <div className="px-2">
              <p className="truncate text-xs font-semibold text-[#E03E65] dark:text-[#FF6584]">
                {rightLabel}
              </p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-[#14162B] dark:text-white">
                {scores.right}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetScores}
            aria-label="Reset scoreboard"
            title="Reset scoreboard"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#6B728E] transition-colors hover:bg-[#EEF2FA] hover:text-[#14162B] dark:text-[#8E93B0] dark:hover:bg-[#272740] dark:hover:text-white"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </section>

        {/* Turn / Status Indicator */}
        <div
          className={`mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-center text-sm font-semibold ${
            peerDisconnected
              ? "border-[#E03E65]/35 bg-[#E03E65]/10 text-[#C4254D] dark:border-[#FF6584]/35 dark:bg-[#FF6584]/15 dark:text-[#FF8AA2]"
              : g.winner
              ? g.winner === "X"
                ? "border-[#5548E8]/40 bg-[#5548E8]/10 text-[#5548E8] dark:border-[#6C63FF]/45 dark:bg-[#6C63FF]/15 dark:text-[#A39DFF]"
                : "border-[#E03E65]/40 bg-[#E03E65]/10 text-[#E03E65] dark:border-[#FF6584]/45 dark:bg-[#FF6584]/15 dark:text-[#FF8AA2]"
              : "border-[#D8DFEE] bg-white text-[#14162B] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:text-white"
          }`}
        >
          {peerDisconnected ? (
            <WifiOff className="h-4 w-4 shrink-0" />
          ) : g.winner ? (
            <Trophy className="h-4 w-4 shrink-0" />
          ) : !isLocalTurn && !g.isGameOver ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#5548E8] dark:text-[#6C63FF]" />
          ) : null}
          <span>{turnGuidance}</span>
        </div>

        {/* 3x3 Board */}
        <div className="my-auto flex flex-col items-center py-5">
          <motion.div
            key={drawShakeKey}
            animate={
              g.isDraw ? { x: [0, -8, 8, -6, 6, -3, 3, 0] } : { x: 0 }
            }
            transition={{ duration: 0.42 }}
            className="grid aspect-square w-full max-w-[400px] grid-cols-3 gap-3 rounded-2xl border border-[#D8DFEE] bg-[#E6ECF7] p-3.5 shadow-sm dark:border-[#2E2E45] dark:bg-[#181828]"
          >
            {g.board.map((cell, idx) => {
              const isWinCell = g.winningCells.includes(idx);
              const isCurrentOldest =
                !g.isGameOver && g.isCurrentPlayerOldest(idx);
              const isOtherOldest =
                !g.isGameOver && !isCurrentOldest && g.isOldestPiece(idx);
              const isSelected = !g.isGameOver && g.selectedPiece === idx;
              const isMovableHint =
                isLocalTurn &&
                isRelocateMovingPhase &&
                g.selectedPiece === null &&
                cell === g.currentPlayer;
              const isValidRelocateTarget =
                isLocalTurn &&
                isRelocateMovingPhase &&
                g.selectedPiece !== null &&
                cell === null;

              const clickable =
                isLocalTurn && !peerDisconnected && g.canPlay(idx);

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleCellClick(idx)}
                  disabled={!clickable}
                  aria-label={`Cell ${idx + 1}${cell ? `, ${cell}` : ", empty"}`}
                  className={`relative flex aspect-square items-center justify-center rounded-xl border text-5xl font-black transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5548E8] sm:text-6xl ${
                    isWinCell
                      ? cell === "X"
                        ? "border-[#5548E8] bg-[#5548E8]/15 dark:border-[#6C63FF] dark:bg-[#6C63FF]/25"
                        : "border-[#E03E65] bg-[#E03E65]/15 dark:border-[#FF6584] dark:bg-[#FF6584]/25"
                      : isSelected
                      ? "border-[#008BA3] bg-[#008BA3]/12 ring-2 ring-[#008BA3]/40 dark:border-[#00E5FF] dark:bg-[#00E5FF]/15 dark:ring-[#00E5FF]/40"
                      : isCurrentOldest
                      ? "border-amber-500/70 bg-amber-500/10 dark:border-amber-400/70 dark:bg-amber-400/10"
                      : isMovableHint
                      ? "border-[#5548E8]/50 bg-white hover:border-[#5548E8] dark:border-[#6C63FF]/50 dark:bg-[#1E1E30] dark:hover:border-[#6C63FF]"
                      : isValidRelocateTarget
                      ? "border-dashed border-[#008BA3]/70 bg-white hover:bg-[#008BA3]/8 dark:border-[#00E5FF]/70 dark:bg-[#1E1E30] dark:hover:bg-[#00E5FF]/10"
                      : "border-[#D8DFEE] bg-white enabled:hover:border-[#A8B5D3] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:enabled:hover:border-[#49496E]"
                  }`}
                >
                  {/* FIFO / Relocate Micro Labels */}
                  {isCurrentOldest && (
                    <span className="pointer-events-none absolute top-1.5 right-2 text-[10px] font-bold tracking-wider text-amber-700 dark:text-amber-300">
                      NEXT
                    </span>
                  )}
                  {isOtherOldest && (
                    <span className="pointer-events-none absolute top-1.5 right-2 text-[10px] font-bold tracking-wider text-[#6B728E] dark:text-[#8E93B0]">
                      3RD
                    </span>
                  )}
                  {isSelected && (
                    <span className="pointer-events-none absolute top-1.5 right-2 text-[10px] font-bold tracking-wider text-[#008BA3] dark:text-[#00E5FF]">
                      MOVE
                    </span>
                  )}

                  {cell ? (
                    <motion.span
                      key={`${idx}-${cell}`}
                      initial={{ scale: 0.45, opacity: 0 }}
                      animate={{
                        scale: isCurrentOldest ? [1, 0.9, 1] : 1,
                        opacity: isCurrentOldest ? [1, 0.55, 1] : 1,
                      }}
                      transition={
                        isCurrentOldest
                          ? { duration: 1.4, repeat: Infinity, ease: "easeInOut" }
                          : { type: "spring", stiffness: 420, damping: 24 }
                      }
                      className={
                        cell === "X"
                          ? "text-[#5548E8] dark:text-[#6C63FF]"
                          : "text-[#E03E65] dark:text-[#FF6584]"
                      }
                    >
                      {cell}
                    </motion.span>
                  ) : isValidRelocateTarget ? (
                    <span className="h-3 w-3 rounded-full border-2 border-[#008BA3]/60 dark:border-[#00E5FF]/70" />
                  ) : null}
                </button>
              );
            })}
          </motion.div>

          <p className="mt-3 text-center text-xs text-[#6B728E] dark:text-[#8E93B0]">
            {BOARD_RULE_META[g.rule].description}
          </p>
        </div>

        {/* Footer Action */}
        <div className="pt-2">
          <button
            type="button"
            onClick={handleNewGame}
            disabled={isOnline && peerDisconnected}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#5548E8] px-5 text-sm font-bold text-white transition-colors hover:bg-[#4639D6] disabled:opacity-50 dark:bg-[#6C63FF] dark:hover:bg-[#5B52EE]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>{g.isGameOver ? "Next Match" : "New Game"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
