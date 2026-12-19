import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "OXO — Tic Tac Toe",
  description:
    "OXO Tic Tac Toe featuring Classic 3x3, 3-Piece FIFO, 3-Piece Relocate, and Ultimate 9x9 modes with AI Bot and Online PvP.",
  openGraph: {
    title: "OXO — Tic Tac Toe",
    description:
      "OXO Tic Tac Toe featuring Classic 3x3, 3-Piece FIFO, 3-Piece Relocate, and Ultimate 9x9 modes with AI Bot and Online PvP.",
  },
};

export const viewport: Viewport = {
  themeColor: "#F4F6FB",
};

const themeInitScript = `
(function() {
  try {
    var saved = window.localStorage.getItem('oxo_theme_mode');
    var isDark = saved === 'dark';
    var color = isDark ? '#12121F' : '#F4F6FB';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.backgroundColor = color;
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', color);
  } catch (_) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="font-[family-name:var(--font-sans),system-ui,sans-serif] bg-[#F4F6FB] dark:bg-[#12121F] text-[#14162B] dark:text-white antialiased min-h-screen overflow-x-hidden selection:bg-[#5548E8]/20 transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
