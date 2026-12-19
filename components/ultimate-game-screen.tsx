"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2, RotateCcw, Trophy, WifiOff } from "lucide-react";
import { motion } from "motion/react";
import { p2pService } from "../lib/firebase-p2p";
import {
  loadScores,
  resetScores,
  saveScores,
  SCORE_BUCKETS,
} from "../lib/score-storage";
import {
  BOT_DIFFICULTY_META,
  BotDifficulty,
  GameMode,
  P2PConnectionStatus,
  PlayerSymbol,
} from "../lib/types";
import { UltimateGameLogic } from "../lib/ultimate-game-logic";
import { ThemeToggleButton } from "./theme-context";

interface UltimateGameScreenProps {
  mode: GameMode.ultimateVsBot | GameMode.ultimateOnlineMultiplayer;
  difficulty: BotDifficulty;
  initialPlayerSymbol: PlayerSymbol;
  isOnlineHost?: boolean;
  roomCode?: string;
  onBack: (nextBotPlayerSymbol?: PlayerSymbol) => void;
}

export default function UltimateGameScreen({
  mode,
  difficulty,
  initialPlayerSymbol,
  isOnlineHost = true,
  roomCode = "",
  onBack,
}: UltimateGameScreenProps) {
  const isOnline = mode === GameMode.ultimateOnlineMultiplayer;
  const scoreBucket = isOnline
    ? SCORE_BUCKETS.ultimateOnline
    : SCORE_BUCKETS.ultimateBot;

  const logicRef = useRef<UltimateGameLogic>(new UltimateGameLogic());
  const [tick, setTick] = useState(0);
  const [humanSymbol, setHumanSymbol] = useState<PlayerSymbol>(
    isOnline ? (isOnlineHost ? "X" : "O") : initialPlayerSymbol
  );
  const [scores, setScores] = useState({ left: 0, right: 0, draw: 0 });
  const [isBotThinking, setIsBotThinking] = useState(false);
  const [peerDisconnected, setPeerDisconnected] = useState(false);

  const botTimerRef = useRef<number | null>(null);
  const roundScoredRef = useRef(false);
  const matchCompletedOnceRef = useRef(false);
  const humanSymbolRef = useRef<PlayerSymbol>(humanSymbol);
  humanSymbolRef.current = humanSymbol;

  const botSymbol: PlayerSymbol = humanSymbol === "X" ? "O" : "X";

  const bump = useCallback(() => {
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    setScores(loadScores(scoreBucket));
  }, [scoreBucket]);

  const recordOutcomeIfFinished = useCallback(() => {
    const logic = logicRef.current;
    if (!logic.isGameOver || roundScoredRef.current) return;
    roundScoredRef.current = true;
    matchCompletedOnceRef.current = true;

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

      const move = g.getBotMove(difficulty, currentBot);
      if (move >= 0) {
        g.play(Math.floor(move / 9), move % 9);
      }

      setIsBotThinking(false);
      recordOutcomeIfFinished();
      bump();
    }, 480);
  }, [isOnline, difficulty, clearBotTimer, recordOutcomeIfFinished, bump]);

  useEffect(() => {
    scheduleBotMoveIfNeeded();
    return () => clearBotTimer();
  }, [scheduleBotMoveIfNeeded, clearBotTimer, humanSymbol]);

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
      if (
        msg.type === "ultimate_tap" &&
        typeof msg.data.boardIndex === "number" &&
        typeof msg.data.cellIndex === "number"
      ) {
        g.play(
          Math.trunc(msg.data.boardIndex),
          Math.trunc(msg.data.cellIndex)
        );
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
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [isOnline, recordOutcomeIfFinished, bump]);

  const handleCellClick = useCallback(
    (boardIndex: number, cellIndex: number) => {
      const g = logicRef.current;
      if (g.isGameOver) return;

      if (isOnline) {
        if (peerDisconnected || g.currentPlayer !== humanSymbol) return;
      } else {
        if (isBotThinking || g.currentPlayer !== humanSymbol) return;
      }

      if (!g.canPlay(boardIndex, cellIndex)) return;

      g.play(boardIndex, cellIndex);
      recordOutcomeIfFinished();
      bump();

      if (isOnline) {
        p2pService.send("ultimate_tap", { boardIndex, cellIndex });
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

  const handleRestart = useCallback(() => {
    clearBotTimer();
    const wasOver = logicRef.current.isGameOver;
    logicRef.current.reset();
    roundScoredRef.current = false;

    if (isOnline) {
      p2pService.send("rematch", {});
      bump();
    } else if (wasOver) {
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

  void tick;
  const g = logicRef.current;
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
    if (g.activeBoardIndex === null) {
      return `Your turn (${humanSymbol}) — play in any open board`;
    }
    return `Your turn (${humanSymbol}) — play in the highlighted board`;
  })();

  return (
    <div className="min-h-screen w-full bg-[#F4F6FB] text-[#14162B] transition-colors duration-200 dark:bg-[#12121F] dark:text-white">
      <div className="mx-auto flex min-h-screen max-w-2xl flex-col px-4 py-5 sm:px-6 sm:py-7">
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
              Ultimate OXO
            </h1>
            <p className="truncate text-xs text-[#6B728E] dark:text-[#8E93B0]">
              {isOnline
                ? `Online PvP · Room ${roomCode}`
                : `VS Bot · ${BOT_DIFFICULTY_META[difficulty].label}`}
            </p>
          </div>

          <ThemeToggleButton />
        </header>

        {/* Scoreboard */}
        <section
          aria-label="Ultimate scoreboard"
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

        {/* Turn Status */}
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
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#16A34A] dark:text-[#00E676]" />
          ) : null}
          <span>{turnGuidance}</span>
        </div>

        {/* 9x9 Ultimate Board */}
        <div className="my-auto flex flex-col items-center py-4">
          <div className="grid aspect-square w-full max-w-[540px] grid-cols-3 gap-2 rounded-2xl border border-[#D8DFEE] bg-[#DFE6F4] p-2.5 shadow-sm sm:gap-3 sm:p-3.5 dark:border-[#2E2E45] dark:bg-[#181828]">
            {g.localBoards.map((subBoard, bIdx) => {
              const subWinner = g.globalBoard[bIdx];
              const subFull = g.isBoardFull(subBoard);
              const isGlobalWinBoard = g.globalWinningCells.includes(bIdx);
              const isBoardPlayable =
                !g.isGameOver &&
                subWinner === null &&
                !subFull &&
                (g.activeBoardIndex === null || g.activeBoardIndex === bIdx);

              return (
                <div
                  key={bIdx}
                  className={`relative grid aspect-square grid-cols-3 gap-1 rounded-xl border p-1 transition-colors sm:gap-1.5 sm:p-1.5 ${
                    isGlobalWinBoard
                      ? subWinner === "X"
                        ? "border-[#5548E8] bg-[#5548E8]/15 ring-2 ring-[#5548E8]/40 dark:border-[#6C63FF] dark:bg-[#6C63FF]/20"
                        : "border-[#E03E65] bg-[#E03E65]/15 ring-2 ring-[#E03E65]/40 dark:border-[#FF6584] dark:bg-[#FF6584]/20"
                      : isBoardPlayable
                      ? "border-[#16A34A] bg-[#16A34A]/8 ring-1 ring-[#16A34A]/35 dark:border-[#00E676] dark:bg-[#00E676]/10 dark:ring-[#00E676]/35"
                      : "border-[#CBD4E8] bg-white/85 dark:border-[#2E2E45] dark:bg-[#1E1E30]/90"
                  }`}
                >
                  {subBoard.map((cell, cIdx) => {
                    const isLocalWinCell =
                      g.localWinningCells[bIdx]?.includes(cIdx) ?? false;
                    const canTap =
                      isLocalTurn &&
                      !peerDisconnected &&
                      g.canPlay(bIdx, cIdx);

                    return (
                      <button
                        key={cIdx}
                        type="button"
                        onClick={() => handleCellClick(bIdx, cIdx)}
                        disabled={!canTap}
                        aria-label={`Board ${bIdx + 1}, cell ${cIdx + 1}${
                          cell ? `, ${cell}` : ", empty"
                        }`}
                        className={`flex aspect-square items-center justify-center rounded-md border text-sm font-extrabold transition-colors sm:rounded-lg sm:text-lg ${
                          isLocalWinCell
                            ? cell === "X"
                              ? "border-[#5548E8]/50 bg-[#5548E8]/12 dark:border-[#6C63FF]/50 dark:bg-[#6C63FF]/20"
                              : "border-[#E03E65]/50 bg-[#E03E65]/12 dark:border-[#FF6584]/50 dark:bg-[#FF6584]/20"
                            : "border-[#D8DFEE] bg-white enabled:hover:border-[#16A34A] dark:border-[#2E2E45] dark:bg-[#161626] dark:enabled:hover:border-[#00E676]"
                        }`}
                      >
                        {cell && (
                          <motion.span
                            key={`${bIdx}-${cIdx}-${cell}`}
                            initial={{ scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{
                              type: "spring",
                              stiffness: 420,
                              damping: 25,
                            }}
                            className={
                              cell === "X"
                                ? "text-[#5548E8] dark:text-[#6C63FF]"
                                : "text-[#E03E65] dark:text-[#FF6584]"
                            }
                          >
                            {cell}
                          </motion.span>
                        )}
                      </button>
                    );
                  })}

                  {/* Conquered Sub-Board Overlay */}
                  {subWinner && (
                    <motion.div
                      initial={{ scale: 0.7, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.2, ease: "easeOut" }}
                      className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-white/80 backdrop-blur-[1px] dark:bg-[#141424]/82"
                    >
                      <span
                        className={`text-5xl font-black sm:text-6xl ${
                          subWinner === "X"
                            ? "text-[#5548E8] dark:text-[#6C63FF]"
                            : "text-[#E03E65] dark:text-[#FF6584]"
                        }`}
                      >
                        {subWinner}
                      </span>
                    </motion.div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Action */}
        <div className="pt-2">
          <button
            type="button"
            onClick={handleRestart}
            disabled={isOnline && peerDisconnected}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 text-sm font-bold text-white transition-colors hover:bg-[#148A3F] disabled:opacity-50 dark:bg-[#00E676] dark:text-[#12121F] dark:hover:bg-[#33EC91]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>{g.isGameOver ? "Next Match" : "Restart"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
