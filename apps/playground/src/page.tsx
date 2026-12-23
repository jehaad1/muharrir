import type { ThemeName } from "@muharrir/react";
import type { ReactNode } from "react";
import "./app.css";

/** The frame every example page shares: its name, its controls and one column that fits a phone. */
export function Page({
  title,
  controls,
  children,
  dir = "ltr",
  theme = "system",
  wide = false,
  fill = false,
}: {
  readonly title: string;
  readonly controls?: ReactNode;
  readonly children: ReactNode;
  readonly dir?: "ltr" | "rtl";
  readonly theme?: ThemeName;
  /** Room for a side column. */
  readonly wide?: boolean;
  /** The page is as tall as the window (a conversation). */
  readonly fill?: boolean;
}): React.JSX.Element {
  return (
    <div
      className="muharrir-root pg-shell"
      dir={dir}
      {...(theme === "system" ? {} : { "data-muharrir-theme": theme })}
      {...(fill ? { "data-fill": "" } : {})}
    >
      <header className="pg-header">
        <h1>{title}</h1>
        {controls ? <div className="pg-controls">{controls}</div> : null}
      </header>
      <main className="pg-main" {...(wide ? { "data-wide": "" } : {})}>
        {children}
      </main>
    </div>
  );
}

/** A count or a log the tests read: present, small and out of the way. */
export function Readout({
  label,
  children,
}: {
  readonly label: string;
  readonly children?: ReactNode;
}): React.JSX.Element {
  return (
    <span className="pg-readout">
      <span aria-hidden="true">{label}</span> <output aria-label={label}>{children}</output>
    </span>
  );
}
