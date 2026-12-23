import { forwardRef } from "react";
import {
  arcPath,
  areaPath,
  type ChartData,
  type ChartKind,
  linePath,
  niceScale,
  radarPoints,
} from "../../view/chart-math.ts";

/** Space around the plot for the axis labels. */
const PAD = { left: 40, right: 8, top: 12, bottom: 32 } as const;
/** Bars stop growing here: a few wide slabs read worse than slim columns with air between them. */
const MAX_BAR = 48;
const BAR_RADIUS = 6;
/** Rough width of one label character at the axis font size. */
const CHAR = 6.2;
const COLORS = ["blue", "green", "orange", "purple", "red", "yellow", "pink", "gray"] as const;
/** Color token of the n-th series (cycles the palette). */
export const colorOf = (i: number): (typeof COLORS)[number] => COLORS[i % COLORS.length] ?? "blue";
const fill = (i: number): React.CSSProperties => ({ fill: `var(--muharrir-${colorOf(i)}-fg)` });
const stroke = (i: number): React.CSSProperties => ({
  stroke: `var(--muharrir-${colorOf(i)}-fg)`,
  fill: "none",
});
const ink: React.CSSProperties = { fill: "var(--muharrir-fg-muted)" };
const grid: React.CSSProperties = { stroke: "var(--muharrir-border)" };

/** Props of {@link ChartSvg}. */
export interface ChartSvgProps {
  readonly kind: ChartKind;
  /** Size of the drawing in CSS px (its width is the container's, so nothing is scaled). */
  readonly size: { readonly w: number; readonly h: number };
  readonly data: ChartData;
  readonly dir: "ltr" | "rtl";
  readonly label: string;
  readonly format: (n: number) => string;
  readonly noSeries: string;
  readonly xLabel: (x: number) => string;
}

interface FrameProps extends React.SVGProps<SVGSVGElement> {
  readonly title: string;
  readonly children: React.ReactNode;
}

/** The `<svg>` element with its accessible title (the label also stays as `aria-label` for assistive tech that ignores `<title>`). */
const Frame = forwardRef<SVGSVGElement, FrameProps>(function Frame(
  { title, children, ...rest },
  ref,
) {
  return (
    <svg ref={ref} {...rest}>
      <title>{title}</title>
      {children}
    </svg>
  );
});

/** The chart as SVG: bar, stacked, line, area, pie, donut, scatter and radar. Own renderer, no dependencies. */
export const ChartSvg: React.ForwardRefExoticComponent<
  ChartSvgProps & React.RefAttributes<SVGSVGElement>
> = forwardRef<SVGSVGElement, ChartSvgProps>(function ChartSvg(
  { kind, size, data, dir, label, format, noSeries, xLabel },
  ref,
) {
  const { w, h } = size;
  const { left, right, top, bottom } = PAD;
  const innerW = w - left - right;
  const innerH = h - top - bottom;
  const flip = dir === "rtl";
  const px = (x: number): number => (flip ? w - x : x);
  const name = (s: { key: string; label: string }): string =>
    s.key === "\u0000" ? noSeries : s.label;
  const common = {
    ref,
    // Text anchors follow the direction; set here so that an exported file keeps it too.
    direction: dir,
    viewBox: `0 0 ${w} ${h}`,
    role: "img",
    "aria-label": label,
    className: "muharrir-db-chart-svg",
    preserveAspectRatio: "xMidYMid meet",
  } as const;

  if (kind === "pie" || kind === "donut") {
    const s = data.series[0];
    const vals = (s?.values ?? []).map((v) => Math.max(0, v ?? 0));
    const total = vals.reduce((a, b) => a + b, 0);
    const [cx, cy, r] = [w / 2, h / 2, Math.min(w, h) / 2 - 12];
    let a0 = 0;
    return (
      <Frame {...common} title={label}>
        {vals.map((v, i) => {
          const a1 = a0 + (total > 0 ? (v / total) * Math.PI * 2 : 0);
          const mid = (a0 + a1) / 2;
          const slice =
            v > 0 ? (
              <path
                key={data.categories[i]?.key ?? i}
                d={arcPath(
                  px(cx),
                  cy,
                  r,
                  kind === "donut" ? r * 0.55 : 0,
                  flip ? -a1 : a0,
                  flip ? -a0 : a1,
                )}
                style={{ ...fill(i), stroke: "var(--muharrir-bg)", strokeWidth: 1.5 }}
              >
                <title>{`${data.categories[i]?.label ?? ""}: ${format(v)}`}</title>
              </path>
            ) : null;
          const pct = total > 0 ? v / total : 0;
          const text =
            pct >= 0.06 ? (
              <text
                key={`t${data.categories[i]?.key ?? i}`}
                x={px(cx + Math.sin(mid) * r * (kind === "donut" ? 0.78 : 0.62))}
                y={cy - Math.cos(mid) * r * (kind === "donut" ? 0.78 : 0.62)}
                textAnchor="middle"
                dominantBaseline="middle"
                style={{ fill: "var(--muharrir-bg)", fontSize: 12, fontWeight: 600 }}
              >{`${Math.round(pct * 100)}%`}</text>
            ) : null;
          a0 = a1;
          return [slice, text];
        })}
      </Frame>
    );
  }

  if (kind === "radar") {
    const [cx, cy, r] = [w / 2, h / 2 + 4, Math.min(w, h) / 2 - 34];
    const max = niceScale(
      0,
      Math.max(0, ...data.series.flatMap((s) => s.values.map((v) => v ?? 0))),
    ).max;
    const n = data.categories.length;
    return (
      <Frame {...common} title={label}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <polygon
            key={f}
            points={radarPoints(
              Array.from({ length: n }, () => max * f),
              cx,
              cy,
              r,
              max,
            )
              .map((p) => `${p.x},${p.y}`)
              .join(" ")}
            style={{ ...grid, fill: "none" }}
          />
        ))}
        {data.categories.map((c, i) => {
          const a = (Math.PI * 2 * i) / Math.max(1, n);
          const x = cx + Math.sin(a) * (r + 12);
          return (
            <text
              key={c.key}
              x={x}
              y={cy - Math.cos(a) * (r + 12)}
              textAnchor="middle"
              dominantBaseline="middle"
              style={{ ...ink, fontSize: 12 }}
            >
              {c.label}
            </text>
          );
        })}
        {data.series.map((s, si) => {
          const pts = radarPoints(s.values, cx, cy, r, max);
          return (
            <polygon
              key={s.key}
              points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
              style={{
                ...fill(si),
                fillOpacity: 0.18,
                stroke: `var(--muharrir-${colorOf(si)}-fg)`,
                strokeWidth: 2,
              }}
            >
              <title>{name(s)}</title>
            </polygon>
          );
        })}
      </Frame>
    );
  }

  if (kind === "scatter") {
    const xs = data.points.map((p) => p.x);
    const ys = data.points.map((p) => p.y);
    const [xMin, xMax] = [Math.min(...xs), Math.max(...xs)];
    const sy = niceScale(Math.min(0, ...ys), Math.max(0, ...ys));
    const sx = (v: number): number =>
      px(left + (xMax === xMin ? innerW / 2 : ((v - xMin) / (xMax - xMin)) * innerW));
    const sY = (v: number): number => top + innerH - ((v - sy.min) / (sy.max - sy.min)) * innerH;
    return (
      <Frame {...common} title={label}>
        {sy.ticks.map((t) => (
          <g key={t}>
            <line x1={px(left)} x2={px(w - right)} y1={sY(t)} y2={sY(t)} style={grid} />
            <text
              x={px(left - 6)}
              y={sY(t)}
              textAnchor="end"
              dominantBaseline="middle"
              style={{ ...ink, fontSize: 12 }}
            >
              {format(t)}
            </text>
          </g>
        ))}
        {data.points.map((p, i) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: scatter points have no identity (duplicates are legitimate)
            key={`${p.x}:${p.y}:${i}`}
            cx={sx(p.x)}
            cy={sY(p.y)}
            r={4}
            style={{ ...fill(0), fillOpacity: 0.75 }}
          >
            <title>{`${p.label}: ${format(p.y)}`}</title>
          </circle>
        ))}
        <text x={px(left)} y={h - 12} textAnchor="start" style={{ ...ink, fontSize: 12 }}>
          {xLabel(xMin)}
        </text>
        <text x={px(w - right)} y={h - 12} textAnchor="end" style={{ ...ink, fontSize: 12 }}>
          {xLabel(xMax)}
        </text>
      </Frame>
    );
  }

  // Cartesian: bar, stacked, line, area
  const stacked = kind === "stacked";
  const n = data.categories.length;
  const totals = data.categories.map((_, c) =>
    data.series.reduce((a, s) => a + Math.max(0, s.values[c] ?? 0), 0),
  );
  const maxVal = stacked
    ? Math.max(0, ...totals)
    : Math.max(0, ...data.series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const minVal = Math.min(0, ...data.series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const sc = niceScale(minVal, maxVal);
  const y = (v: number): number => top + innerH - ((v - sc.min) / (sc.max - sc.min)) * innerH;
  const band = innerW / Math.max(1, n);
  const cx = (i: number): number => px(left + band * (i + 0.5));
  const step = Math.ceil(n / Math.max(1, Math.min(12, Math.floor(innerW / 44))));
  const room = Math.max(4, Math.floor((band * step - 4) / CHAR)); // characters a category label has room for
  const across = stacked ? 1 : Math.max(1, data.series.length);
  const barW = Math.max(2, Math.min(MAX_BAR, (band * 0.72) / across));
  return (
    <Frame {...common} title={label}>
      {sc.ticks.map((t) => (
        <g key={t}>
          <line x1={px(left)} x2={px(w - right)} y1={y(t)} y2={y(t)} style={grid} />
          <text
            x={px(left - 6)}
            y={y(t)}
            textAnchor="end"
            dominantBaseline="middle"
            style={{ ...ink, fontSize: 12 }}
          >
            {format(t)}
          </text>
        </g>
      ))}
      {data.categories.map((c, i) =>
        i % step === 0 ? (
          <text
            key={c.key}
            x={cx(i)}
            y={h - 10}
            textAnchor="middle"
            style={{ ...ink, fontSize: 12 }}
          >
            {c.label.length > room ? `${c.label.slice(0, room - 1)}…` : c.label}
            <title>{c.label}</title>
          </text>
        ) : null,
      )}
      {kind === "bar" || stacked
        ? data.series.map((s, si) =>
            s.values.map((v, i) => {
              if (v === null) return null;
              const below = stacked
                ? data.series.slice(0, si).reduce((a, p) => a + Math.max(0, p.values[i] ?? 0), 0)
                : 0;
              const x0 = stacked
                ? cx(i) - barW / 2
                : cx(i) - (barW * data.series.length) / 2 + si * barW;
              const [y0, y1] = [y(below + Math.max(0, v)), y(below + Math.min(0, v))];
              return (
                <path
                  key={`${s.key}:${data.categories[i]?.key}`}
                  d={barPath(
                    x0,
                    Math.min(y0, y1),
                    Math.max(1, barW - 2),
                    Math.max(1, Math.abs(y1 - y0)),
                    // Only the end away from the axis is round, and of a stack only the last part's.
                    stacked && si !== topOf(data.series, i) ? "none" : v < 0 ? "bottom" : "top",
                  )}
                  style={fill(si)}
                >
                  <title>{`${name(s)}, ${data.categories[i]?.label}: ${format(v)}`}</title>
                </path>
              );
            }),
          )
        : data.series.map((s, si) => {
            const pts = s.values.flatMap((v, i) =>
              v === null ? [] : [{ x: cx(i), y: y(v), v, i }],
            );
            return (
              <g key={s.key}>
                {kind === "area" ? (
                  <path d={areaPath(pts, y(0))} style={{ ...fill(si), fillOpacity: 0.18 }} />
                ) : null}
                <path d={linePath(pts)} style={{ ...stroke(si), strokeWidth: 2 }} />
                {pts.map((p) => (
                  <circle key={p.i} cx={p.x} cy={p.y} r={3.5} style={fill(si)}>
                    <title>{`${name(s)}, ${data.categories[p.i]?.label}: ${format(p.v)}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}
    </Frame>
  );
});

/** A bar with its data end rounded. */
function barPath(
  x: number,
  y: number,
  w: number,
  h: number,
  end: "top" | "bottom" | "none",
): string {
  const r = end === "none" ? 0 : Math.min(BAR_RADIUS, w / 2, h);
  const [a, b] = end === "top" ? [r, 0] : [0, r];
  return [
    `M${x} ${y + a}`,
    `q0 ${-a} ${a} ${-a}`,
    `h${w - 2 * a}`,
    `q${a} 0 ${a} ${a}`,
    `v${h - a - b}`,
    `q0 ${b} ${-b} ${b}`,
    `h${2 * b - w}`,
    `q${-b} 0 ${-b} ${-b}`,
    "z",
  ].join("");
}

/** Index of the last series with something to draw in category `c` (the top of its stack). */
function topOf(series: ChartData["series"], c: number): number {
  let top = 0;
  series.forEach((s, i) => {
    if ((s.values[c] ?? 0) > 0) top = i;
  });
  return top;
}
