import type { AppTheme } from "./store";

const THEME_HINT_KEY = "itimonittou-theme";
const ACCENT_HINT_KEY = "itimonittou-accent";
const themeColors: Record<AppTheme, string> = {
  classic: "#ffffff",
  "aqua-dark": "#14242c",
  "aqua-light": "#ffffff",
};

export const accentOptions = [
  { id: "indigo", label: "藍", light: "#293a59", dark: "#adc3ee" },
  { id: "blue", label: "青", light: "#2457aa", dark: "#90baff" },
  { id: "sky", label: "水色", light: "#176b8c", dark: "#82d5f4" },
  { id: "teal", label: "青緑", light: "#007d90", dark: "#5edce9" },
  { id: "emerald", label: "緑", light: "#257448", dark: "#81d5a2" },
  { id: "olive", label: "オリーブ", light: "#677126", dark: "#becf83" },
  { id: "amber", label: "琥珀", light: "#886007", dark: "#efc66c" },
  { id: "orange", label: "橙", light: "#a5531e", dark: "#f4b080" },
  { id: "vermilion", label: "朱", light: "#a44234", dark: "#efa294" },
  { id: "rose", label: "ローズ", light: "#a83d65", dark: "#f2a0be" },
  { id: "purple", label: "紫", light: "#7450a0", dark: "#c8acf0" },
  { id: "slate", label: "墨", light: "#4e5c6d", dark: "#b8c6d6" },
] as const;
export type AccentColor = (typeof accentOptions)[number]["id"];

export function isAccentColor(value: unknown): value is AccentColor {
  return accentOptions.some((option) => option.id === value);
}

export function resolveAccent(
  theme: AppTheme,
  accent?: AccentColor,
): AccentColor {
  return accent ?? (theme === "classic" ? "indigo" : "teal");
}

function blendWithPaper(color: string, paper: string, weight: number): string {
  const channels = [1, 3, 5].map((offset) => {
    const accent = Number.parseInt(color.slice(offset, offset + 2), 16);
    const background = Number.parseInt(paper.slice(offset, offset + 2), 16);
    return Math.round(accent * weight + background * (1 - weight))
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export function applyTheme(theme: AppTheme, accent?: AccentColor) {
  const root = document.documentElement;
  const selected = resolveAccent(theme, accent);
  const option = accentOptions.find((item) => item.id === selected)!;
  const dark = theme === "aqua-dark";
  const color = dark ? option.dark : option.light;
  const onAccent = dark ? "#102830" : "#ffffff";
  root.dataset.theme = theme;
  root.dataset.accent = selected;
  // Inline variables override the three theme palettes in every load order.
  root.style.setProperty("--accent", color);
  root.style.setProperty("--accent-on", onAccent);
  root.style.setProperty(
    "--accent-soft",
    blendWithPaper(color, themeColors[theme], dark ? 0.18 : 0.09),
  );
  root.style.setProperty("--green", color);
  root.style.setProperty("--theme-accent", color);
  root.style.setProperty("--theme-accent-text", color);
  root.style.setProperty("--theme-on-accent", onAccent);
  document
    .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute("content", themeColors[theme]);
  try {
    localStorage.setItem(THEME_HINT_KEY, theme);
    localStorage.setItem(ACCENT_HINT_KEY, selected);
  } catch {
    /* IndexedDB remains the source of truth. */
  }
}

export function restoreThemeHint() {
  try {
    const theme = localStorage.getItem(THEME_HINT_KEY);
    const accent = localStorage.getItem(ACCENT_HINT_KEY);
    if (
      theme === "classic" ||
      theme === "aqua-dark" ||
      theme === "aqua-light"
    ) {
      applyTheme(theme, isAccentColor(accent) ? accent : undefined);
    }
  } catch {
    /* Default palette remains available until IndexedDB is loaded. */
  }
}
