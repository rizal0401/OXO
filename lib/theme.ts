export const THEME_STORAGE_KEY = "oxo_theme_mode";

export interface OxoThemePalette {
  isDark: boolean;
  bgColor: string;
  surfaceColor: string;
  lineColor: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textSubtle: string;
  hintText: string;
  accentX: string;
  accentO: string;
  accentOnline: string;
  accentUltimate: string;
  activeBoardColor: string;
  badgeBg: string;
  badgeBorder: string;
  drawBannerBg: string;
  drawBannerBorder: string;
  shadowColor: string;
  overlayBg: string;
  buttonFgOnOnline: string;
  toggleIconColor: string;
}

export const LIGHT_PALETTE: OxoThemePalette = {
  isDark: false,
  bgColor: "#F4F6FB",
  surfaceColor: "#FFFFFF",
  lineColor: "#D8DFEE",
  textPrimary: "#14162B",
  textSecondary: "#4B516E",
  textMuted: "#6B728E",
  textSubtle: "#7D85A1",
  hintText: "#A4ABC2",
  accentX: "#5548E8",
  accentO: "#E03E65",
  accentOnline: "#008BA3",
  accentUltimate: "#16A34A",
  activeBoardColor: "#16A34A",
  badgeBg: "#E9EDF7",
  badgeBorder: "#D0D8EA",
  drawBannerBg: "#E9EDF7",
  drawBannerBorder: "#C8D0E4",
  shadowColor: "rgba(20, 22, 43, 0.08)",
  overlayBg: "rgba(244, 246, 251, 0.92)",
  buttonFgOnOnline: "#FFFFFF",
  toggleIconColor: "#3A3F5C",
};

export const DARK_PALETTE: OxoThemePalette = {
  isDark: true,
  bgColor: "#12121F",
  surfaceColor: "#1E1E30",
  lineColor: "#2E2E45",
  textPrimary: "#FFFFFF",
  textSecondary: "rgba(255, 255, 255, 0.72)",
  textMuted: "rgba(255, 255, 255, 0.56)",
  textSubtle: "rgba(255, 255, 255, 0.40)",
  hintText: "rgba(255, 255, 255, 0.26)",
  accentX: "#6C63FF",
  accentO: "#FF6584",
  accentOnline: "#00E5FF",
  accentUltimate: "#00E676",
  activeBoardColor: "#4CAF50",
  badgeBg: "rgba(255, 255, 255, 0.05)",
  badgeBorder: "rgba(255, 255, 255, 0.12)",
  drawBannerBg: "rgba(255, 255, 255, 0.05)",
  drawBannerBorder: "rgba(255, 255, 255, 0.24)",
  shadowColor: "rgba(0, 0, 0, 0.47)",
  overlayBg: "rgba(18, 18, 31, 0.86)",
  buttonFgOnOnline: "#12121F",
  toggleIconColor: "#FFD54F",
};

export function readSavedThemeIsDark(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark";
  } catch {
    return false;
  }
}

export function writeSavedTheme(isDark: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function syncDomTheme(isDark: boolean): void {
  if (typeof document === "undefined") return;
  try {
    const color = isDark ? DARK_PALETTE.bgColor : LIGHT_PALETTE.bgColor;
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.style.backgroundColor = color;
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    if (document.body) {
      document.body.style.backgroundColor = color;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", color);
    }
  } catch {
    // Ignore DOM access issues.
  }
}
