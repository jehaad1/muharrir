import type { SVGProps } from "react";

/** The built-in icon set (24×24, stroke-based; inherits `currentColor`). */
export const ICON_PATHS = {
  alt: "M3.5 17.5L8 6.5l4.5 11M5 14h6M15.5 8H21M15.5 12.5H21M15.5 17H21",
  globe:
    "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17",
  bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z",
  italic: "M10 5h8M6 19h8M14 5l-4 14",
  underline: "M7 4v7a5 5 0 0 0 10 0V4M5 20h14",
  strike:
    "M5 12h14M16 6.5C15.3 5.5 13.9 5 12.2 5 9.9 5 8 6.1 8 8c0 1.3.9 2.2 2.4 2.7M8 17.5c.8 1 2.2 1.5 4 1.5 2.4 0 4-1.2 4-3.2 0-1-.4-1.8-1.2-2.3",
  code: "M9 8l-4 4 4 4M15 8l4 4-4 4",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  unlink: "M9.5 7.5l1-1a4 4 0 0 1 5.7 5.7l-1 1M14.5 16.5l-1 1a4 4 0 0 1-5.7-5.7l1-1M4 4l16 16",
  highlight: "M9 11l5 5M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16zM13 20h7",
  "clear-format": "M5 5h11M10.5 5v14M8 19h5M15 12.5l5 5M20 12.5l-5 5",
  subscript:
    "M4 5l8 9M12 5l-8 9M17 17.5c0-1 .8-1.5 1.8-1.5s1.7.6 1.7 1.4c0 .7-.5 1.1-1.2 1.6L17 20.5h3.6",
  superscript:
    "M4 8l8 9M12 8l-8 9M17 5.5c0-1 .8-1.5 1.8-1.5s1.7.6 1.7 1.4c0 .7-.5 1.1-1.2 1.6L17 8.5h3.6",
  paragraph: "M13 4v16M17 4v16M13 4H9.5a4 4 0 0 0 0 8H13",
  heading: "M5 5v14M13 5v14M5 12h8M17 12l2-1.5V19",
  "heading-2":
    "M5 5v14M13 5v14M5 12h8M16.5 12.2c.2-1 .9-1.7 1.9-1.7 1.1 0 1.9.7 1.9 1.7 0 .8-.4 1.4-1.2 2.1L16.5 19h3.9",
  "heading-3":
    "M5 5v14M13 5v14M5 12h8M16.6 11.3c.4-.5 1-.8 1.8-.8 1 0 1.8.6 1.8 1.5s-.7 1.5-1.7 1.5c1.1 0 1.9.7 1.9 1.7 0 1-.8 1.8-2 1.8-.8 0-1.5-.3-1.9-.9",
  "list-bullet": "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  "list-ordered":
    "M10 6h10M10 12h10M10 18h10M4 5.2l1.2-.7V9M4 14.7c.2-.7.8-1 1.4-1 .8 0 1.4.5 1.4 1.2 0 .6-.4 1-1 1.4L4 17.5h3M4 20.5h2a1 1 0 0 1 0 2H4.8",
  "list-check":
    "M3.5 6.5l1.5 1.5 3-3M3.5 12.5l1.5 1.5 3-3M3.5 18.5l1.5 1.5 3-3M12 7h9M12 13h9M12 19h9",
  quote: "M7 7h4v5a4 4 0 0 1-4 4M15 7h4v5a4 4 0 0 1-4 4",
  "code-block": "M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 6l-3 12",
  divider: "M4 12h16",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
  "chevron-down": "M6 9l6 6 6-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  "external-link": "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  "align-start": "M4 6h16M4 10h10M4 14h16M4 18h10",
  "align-center": "M4 6h16M7 10h10M4 14h16M7 18h10",
  plus: "M12 5v14M5 12h14",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  "text-color": "M6 16 12 4l6 12M8.2 11.5h7.6",
  "font-size": "M4 18 9 6l5 12M5.8 14h6.4M16 18l2.5-6 2.5 6M17 16h3",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z",
  unlock:
    "M7 11V8a5 5 0 0 1 9.5-2M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z",
  trash: "M5 7h14M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3",
  copy: "M9 9h10v11H9zM5 15V4h10",
  "arrow-up": "M12 19V5M6 11l6-6 6 6",
  "arrow-down": "M12 5v14M6 13l6 6 6-6",
  callout: "M4 5h16v11H9l-5 4zM12 9v3M12 14h.01",
  toggle: "M5 6l6 6-6 6M13 7h7M13 12h7M13 17h7",
  columns: "M4 5h7v14H4zM13 5h7v14h-7z",
  math: "M18 5H7l6 7-6 7h11",
  toc: "M4 6h16M8 12h12M8 18h12M4 12h.01M4 18h.01",
  "page-break": "M4 12h3M10.5 12h3M17 12h3M7 5v4h10V5M7 19v-4h10v4",
  sort: "M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3",
  "align-end": "M4 6h16M10 10h10M4 14h16M10 18h10",
  table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14M15 5v14",
  "row-above": "M4 13h16v6H4zM12 4v6M9 7h6",
  "row-below": "M4 5h16v6H4zM12 14v6M9 17h6",
  "column-before": "M13 4h6v16h-6zM4 12h6M7 9v6",
  "column-after": "M5 4h6v16H5zM14 12h6M17 9v6",
  "row-delete": "M4 9h16v6H4zM9 4l6 3M15 4L9 7",
  "column-delete": "M9 4h6v16H9zM3 9l3 3-3 3M21 9l-3 3 3 3",
  "header-row": "M4 5h16v14H4zM4 10h16M4 5h16v5H4z",
  merge: "M4 5h16v14H4zM4 12h5M20 12h-5M9 9l3 3-3 3M15 9l-3 3 3 3",
  split: "M4 5h16v14H4zM12 5v14M8 10l-2 2 2 2M16 10l2 2-2 2",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  video: "M4 6h12v12H4zM16 10l5-3v10l-5-3",
  audio: "M9 18V6l10-2v12M9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM19 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  file: "M7 3h7l5 5v13H7zM14 3v5h5",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  refresh: "M20 11a8 8 0 1 0-2 6M20 5v6h-6",
  comment: "M4 5h16v11h-8l-5 4v-4H4zM8 9h8M8 12h5",
  sparkles:
    "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 14l.9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9z",
  database:
    "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  board: "M4 5h4.5v14H4zM9.75 5h4.5v9h-4.5zM15.5 5H20v12h-4.5z",
  calendar:
    "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10h16M8 4v4M16 4v4",
  gallery: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  timeline: "M4 6h8M8 12h10M6 18h7M4 3v18",
  chart: "M5 20V10M10 20V4M15 20v-7M20 20V8",
  filter: "M4 5h16l-6 8v6l-4-2v-4z",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  star: "M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.2 7.2 18.9l1-5.4-4-3.8 5.4-.7z",
  rows: "M4 6h16M4 12h16M4 18h16",
  upload: "M12 16V5M7 9l5-5 5 5M5 20h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  "chevron-left": "M15 6l-6 6 6 6",
  "chevron-right": "M9 6l6 6-6 6",
  palette:
    "M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.5-.3-1-.3-1.5 0-.8.6-1.5 1.5-1.5H17a4 4 0 0 0 4-4c0-5-4-9-9-9zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01",
  "header-column": "M4 5h16v14H4zM9 5v14M4 5h5v14H4z",
  "arrow-left": "M19 12H5M11 6l-6 6 6 6",
  "arrow-right": "M5 12h14M13 6l6 6-6 6",
  "width-full": "M4 12h16M4 8v8M20 8v8M8 10l-3 2 3 2M16 10l3 2-3 2",
} as const;

/** Name of a built-in icon. */
export type IconName = keyof typeof ICON_PATHS;

/** Props of {@link Icon}. */
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  readonly name: IconName;
  /** Flip horizontally in RTL (arrows, undo/redo, indent). */
  readonly mirror?: boolean;
}

/**
 * Decorative SVG icon (always `aria-hidden`; give the parent button an accessible name).
 * @example
 * ```tsx
 * import { Icon } from "@muharrir/react";
 *
 * export const Bold = () => <Icon name="bold" />;
 * ```
 */
export function Icon({ name, mirror, className, ...rest }: IconProps): React.JSX.Element {
  return (
    <svg
      className={["muharrir-icon", className].filter(Boolean).join(" ")}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      {...(mirror ? { "data-mirror": "" } : {})}
      {...rest}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
