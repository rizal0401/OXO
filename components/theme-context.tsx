"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Moon, Sun } from "lucide-react";
import { motion } from "motion/react";
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  OxoThemePalette,
  readSavedThemeIsDark,
  syncDomTheme,
  writeSavedTheme,
} from "../lib/theme";

interface ThemeContextValue {
  isDark: boolean;
  palette: OxoThemePalette;
  toggleTheme: () => void;
  setThemeDark: (dark: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  isDark: false,
  palette: LIGHT_PALETTE,
  toggleTheme: () => {},
  setThemeDark: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [isDark, setIsDark] = useState<boolean>(false);

  useEffect(() => {
    const saved = readSavedThemeIsDark();
    setIsDark(saved);
    syncDomTheme(saved);
  }, []);

  const setThemeDark = useCallback((nextDark: boolean) => {
    setIsDark(nextDark);
    writeSavedTheme(nextDark);
    syncDomTheme(nextDark);
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      writeSavedTheme(next);
      syncDomTheme(next);
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      isDark,
      palette: isDark ? DARK_PALETTE : LIGHT_PALETTE,
      toggleTheme,
      setThemeDark,
    }),
    [isDark, toggleTheme, setThemeDark]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useOxoTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function ThemeToggleButton() {
  const { isDark, toggleTheme } = useOxoTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D8DFEE] bg-white text-[#3A3F5C] shadow-xs transition-colors duration-150 hover:bg-[#EEF2FA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5548E8] dark:border-[#2E2E45] dark:bg-[#1E1E30] dark:text-[#FFD54F] dark:hover:bg-[#272740]"
    >
      <motion.span
        key={isDark ? "sun" : "moon"}
        initial={{ rotate: -25, scale: 0.8, opacity: 0 }}
        animate={{ rotate: 0, scale: 1, opacity: 1 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="flex items-center justify-center"
      >
        {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </motion.span>
    </button>
  );
}
