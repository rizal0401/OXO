"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { p2pService } from "../lib/firebase-p2p";
import {
  BoardRule,
  BotDifficulty,
  GameMode,
  PlayerSymbol,
} from "../lib/types";
import GameScreen from "./game-screen";
import MenuScreen from "./menu-screen";
import { ThemeProvider } from "./theme-context";
import UltimateGameScreen from "./ultimate-game-screen";

type ActiveView =
  | { kind: "menu" }
  | {
      kind: "classic";
      mode: GameMode.vsBot | GameMode.onlineMultiplayer;
      rule: BoardRule;
      difficulty: BotDifficulty;
      playerSymbol: PlayerSymbol;
      isOnlineHost?: boolean;
      roomCode?: string;
    }
  | {
      kind: "ultimate";
      mode: GameMode.ultimateVsBot | GameMode.ultimateOnlineMultiplayer;
      difficulty: BotDifficulty;
      playerSymbol: PlayerSymbol;
      isOnlineHost?: boolean;
      roomCode?: string;
    };

export default function OxoApp() {
  const [view, setView] = useState<ActiveView>({ kind: "menu" });
  const [botPlayerSymbol, setBotPlayerSymbol] = useState<PlayerSymbol>("X");
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(null);

  useEffect(() => {
    const code = p2pService.getInitialRoomFromUrl();
    if (code && code.length === 6) {
      setInitialRoomCode(code);
      p2pService.clearRoomFromUrl();
    }
  }, []);

  const handleClearInitialRoom = useCallback(() => {
    setInitialRoomCode(null);
  }, []);

  const handleBackToMenu = useCallback((nextSymbol?: PlayerSymbol) => {
    if (nextSymbol) {
      setBotPlayerSymbol(nextSymbol);
    }
    setView({ kind: "menu" });
  }, []);

  const handleStartClassicBot = useCallback(
    (
      rule: BoardRule,
      difficulty: BotDifficulty,
      playerSymbol: PlayerSymbol
    ) => {
      setBotPlayerSymbol(playerSymbol);
      setView({
        kind: "classic",
        mode: GameMode.vsBot,
        rule,
        difficulty,
        playerSymbol,
      });
    },
    []
  );

  const handleStartUltimateBot = useCallback(
    (difficulty: BotDifficulty, playerSymbol: PlayerSymbol) => {
      setBotPlayerSymbol(playerSymbol);
      setView({
        kind: "ultimate",
        mode: GameMode.ultimateVsBot,
        difficulty,
        playerSymbol,
      });
    },
    []
  );

  const handleStartOnlineClassic = useCallback(
    (rule: BoardRule, isHost: boolean, roomCode: string) => {
      setView({
        kind: "classic",
        mode: GameMode.onlineMultiplayer,
        rule,
        difficulty: BotDifficulty.medium,
        playerSymbol: isHost ? "X" : "O",
        isOnlineHost: isHost,
        roomCode,
      });
    },
    []
  );

  const handleStartOnlineUltimate = useCallback(
    (isHost: boolean, roomCode: string) => {
      setView({
        kind: "ultimate",
        mode: GameMode.ultimateOnlineMultiplayer,
        difficulty: BotDifficulty.medium,
        playerSymbol: isHost ? "X" : "O",
        isOnlineHost: isHost,
        roomCode,
      });
    },
    []
  );

  return (
    <ThemeProvider>
      <AnimatePresence mode="wait">
        {view.kind === "menu" && (
          <motion.div
            key="menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <MenuScreen
              initialPlayerSymbol={botPlayerSymbol}
              initialRoomCode={initialRoomCode}
              onClearInitialRoom={handleClearInitialRoom}
              onStartClassicBot={handleStartClassicBot}
              onStartUltimateBot={handleStartUltimateBot}
              onStartOnlineClassic={handleStartOnlineClassic}
              onStartOnlineUltimate={handleStartOnlineUltimate}
            />
          </motion.div>
        )}

        {view.kind === "classic" && (
          <motion.div
            key={`classic-${view.mode}-${view.roomCode ?? "bot"}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
          >
            <GameScreen
              mode={view.mode}
              initialRule={view.rule}
              difficulty={view.difficulty}
              initialPlayerSymbol={view.playerSymbol}
              isOnlineHost={view.isOnlineHost}
              roomCode={view.roomCode}
              onBack={handleBackToMenu}
            />
          </motion.div>
        )}

        {view.kind === "ultimate" && (
          <motion.div
            key={`ultimate-${view.mode}-${view.roomCode ?? "bot"}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
          >
            <UltimateGameScreen
              mode={view.mode}
              difficulty={view.difficulty}
              initialPlayerSymbol={view.playerSymbol}
              isOnlineHost={view.isOnlineHost}
              roomCode={view.roomCode}
              onBack={handleBackToMenu}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </ThemeProvider>
  );
}
