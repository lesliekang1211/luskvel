import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useEffect, useState } from "react";
declare global {
  interface Window {
    windowControls: {
      minimize(): void;
      toggle(): void;
      close(): void;
      observe(listener: (maximized: boolean) => void): () => void;
    };
  }
}
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  const controls = window.windowControls;
  useEffect(() => controls.observe(setMaximized), [controls]);
  return (
    <div className="window-controls" role="group" aria-label="窗口控制">
      <Action icon="minimize" label="最小化" onClick={controls.minimize} />
      <Action
        icon={maximized ? "restore" : "maximize"}
        label={maximized ? "还原" : "最大化"}
        onClick={controls.toggle}
      />
      <Action
        icon="x"
        label="关闭窗口"
        className="window-close"
        onClick={controls.close}
      />
    </div>
  );
}
const paths = {
  dataset: "M3 4h18v16H3z M3 9h18 M3 14h18 M10 9v11",
  star: "m12 3 2.9 5.9 6.5.95-4.7 4.56 1.1 6.44L12 17.8l-5.8 3.05 1.1-6.44-4.7-4.56 6.5-.95Z",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  minimize: "M4 12h16",
  maximize: "M5 5h14v14H5z",
  restore: "M5 8h11v11H5zM8 8V5h11v11h-3",
  panel: "M3 4h18v16H3z M9 4v16",
  inspectors: "M3 4h18v16H3z M15 4v16",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6",
  file: "M5 2h9l5 5v15H5z M14 2v6h5M9 12h6M9 16h4",
  folder:
    "M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z",
  book: "M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14",
  plus: "M5 12h14M12 5v14",
  right: "m9 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  left: "m15 6-6 6 6 6",
  up: "m6 15 6-6 6 6",
  play: "M6 4v16l14-8Z",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  moon: "M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z",
  check: "m4 12 5 5L20 6",
  link: "M10 13a4 4 0 0 0 6 0l4-4a4.25 4.25 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4.25 4.25 0 0 0 6 6l2-2",
  focus: "M3 9V4h5M16 4h5v5M3 15v5h5M16 20h5v-5",
  outline: "M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  math: "M18 5q-5-4-6 3l-2 9q-1 6-6 3M6 11h11",
  graph:
    "M7 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M19 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M7 9l9-3 M6 12l8 6 M18 8l-2 8",
  x: "M6 6l12 12M6 18 18 6",
  layers: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  save: "M4 3h12l5 5v13H4z M8 3v6h8V3M8 21v-7h9v7",
  pc: "M2 4h20v13H2zM12 17v4M7 21h10",
  terminal: "M3 4h18v16H3zM7 9l3 3-3 3M13 15h4",
  settings:
    "M3 7h5M12 7h9M3 17h10M17 17h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  hash: "M4 9h16M3 15h16M10 3 7 21M17 3l-3 18",
  lock: "M6 10h12v11H6zM8 10V7a4 4 0 1 1 8 0v3M12 14v3",
  pen: "M3 21l1-5L17 3l4 4L8 20zM14 6l4 4",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  more: "M5 12h.5M12 12h.5M19 12h.5",
  paragraph: "M14 21V4H9a5 5 0 0 0 0 10h5M19 4v17M13 4h8",
  split: "M3 4h18v16H3zM12 4v16",
  alert: "M12 3 2 21h20ZM12 9v5M12 17v.2",
  move: "M3 12h17m-6-6 6 6-6 6",
  system: "M3 4h18v13H3zM12 17v4M8 21h8",
};
export type Glyph = keyof typeof paths;
export function Icon({ name, size = 16 }: { name: Glyph; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      aria-hidden="true"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Logo() {
  return (
    <svg
      className="logo"
      aria-hidden="true"
      width="26"
      height="26"
      viewBox="0 0 32 32"
      fill="currentColor"
    >
      <path d="M3 6 10 2v19l15-9v7L10 28l-7-4Z" />
      <path d="M14 2h6v9l-6 4zM14 30l15-9v7l-4 2z" opacity=".72" />
    </svg>
  );
}
export function Action({
  icon,
  label,
  children,
  size,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: Glyph;
  label: string;
  children?: ReactNode;
  size?: number;
}) {
  return (
    <button type="button" title={label} aria-label={label} {...props}>
      <Icon name={icon} size={size} />
      {children}
    </button>
  );
}
export const themes = { light: "浅色", dark: "深色", system: "跟随系统" };
type Theme = keyof typeof themes;
const media = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(mode: Theme) {
  document.documentElement.dataset.theme =
    mode === "system" ? (media.matches ? "dark" : "light") : mode;
}
const initial =
  localStorage.getItem("luskvel.appearance") ?? window.notes?.initialTheme;
const preferred: Theme =
  initial === "light" || initial === "dark" ? initial : "system";
applyTheme(preferred);
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(preferred);
  useEffect(() => {
    const apply = () => applyTheme(theme);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  return {
    theme,
    choose: (value: Theme) => {
      localStorage.setItem("luskvel.appearance", value);
      setTheme(value);
    },
  };
}
