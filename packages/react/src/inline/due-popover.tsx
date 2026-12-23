import { dueQuickPicks, loadDue } from "@muharrir/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { createPositionService } from "../geometry/position-service.ts";
import { Popover } from "../ui/popover.tsx";
import { DueTime } from "./due-time.tsx";

/** Props of {@link DuePopover}. */
export interface DuePopoverProps {
  /** The chip's first position. */
  readonly at: number;
  readonly onClose: () => void;
}

/** The popover's words, in its own chunk (hosts add a locale with `editor.t.extend`); English is the fallback. */
// module-state-ok: immutable catalogue
const DUE_MESSAGES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: {
    "due.pick": "Due date",
    "due.previous": "Previous month",
    "due.next": "Next month",
    "due.time": "Time",
    "due.addTime": "Add a time",
    "due.badTime": "Try 5pm or 17:30",
    "due.noTime": "No time",
    "due.remove": "Remove date",
    "due.today": "Today",
    "due.tomorrow": "Tomorrow",
    "due.weekend": "Weekend",
    "due.nextWeek": "Next week",
  },
  ar: {
    "due.pick": "تاريخ الاستحقاق",
    "due.previous": "الشهر السابق",
    "due.next": "الشهر التالي",
    "due.time": "الوقت",
    "due.addTime": "أضف وقتا",
    "due.badTime": "جرب ٥م أو ١٧:٣٠",
    "due.noTime": "بلا وقت",
    "due.remove": "احذف التاريخ",
    "due.today": "اليوم",
    "due.tomorrow": "غدا",
    "due.weekend": "نهاية الأسبوع",
    "due.nextWeek": "الأسبوع القادم",
  },
};

const pad = (n: number): string => String(n).padStart(2, "0");
const dayValue = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (value: string): Date => {
  const [y = 1970, m = 1, d = 1] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** The chip at `at`: its range and value, or `null` once it is gone. */
function chipAt(
  doc: {
    nodeAt(pos: number): {
      marks: readonly { type: { name: string }; attrs: Record<string, unknown> }[];
      nodeSize: number;
    } | null;
  },
  at: number,
): { to: number; value: string } | null {
  const node = doc.nodeAt(at);
  const mark = node?.marks.find((m) => m.type.name === "due");
  return node && mark ? { to: at + node.nodeSize, value: String(mark.attrs["date"] ?? "") } : null;
}

/**
 * The date popover of a due chip (a click or a tap on it): a month, the quick picks and a time. A change rewrites the
 * chip (`updateDue`), so its value and its words stay in step.
 */
export function DuePopover({ at, onClose }: DuePopoverProps): React.JSX.Element | null {
  const { editor } = useEditorContext();
  editor.t.extend(DUE_MESSAGES);
  const t = (key: string): string => editor.t.tx(key);
  const rows = editor.isMounted ? dueQuickPicks(editor.tiptap.state) : null;
  // Today, Tomorrow, Weekend, Next week: never two on one day (core's `quickDays`, mirrored by the native apps).
  const picks = rows ?? [];
  // The host's digits and clock ("ar-u-nu-arab"), as the menu writes them; the grid is a Gregorian month, so its words
  // are too, and its weeks start on the reader's first day.
  const lang = picks[0]?.lang ?? editor.locale;
  const weekStart = picks[0]?.weekStart ?? 0;
  // A document opened with chips but no `@` typed yet: the due chunk (picks, times) arrives, then the popover draws again.
  const [, redraw] = useState(0);
  useEffect(() => {
    if (rows === null)
      loadDue().then(
        () => redraw((n) => n + 1),
        () => undefined,
      );
  }, [rows]);
  const service = useMemo(
    () => createPositionService(() => (editor.isMounted ? editor.tiptap.view : null)),
    [editor],
  );
  const chip = editor.isMounted ? chipAt(editor.tiptap.state.doc, at) : null;
  const value = chip?.value ?? "";
  const time = value.length > 10 ? value.slice(11) : "";
  // Today is the host's (its clock and time zone, in the first pick), never this device's; the device's only until the
  // picks arrive.
  const today = picks[0]?.value.slice(0, 10) ?? dayValue(new Date());
  const [month, setMonth] = useState(() => {
    const d = parse(value || today);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const grid = useRef<HTMLDivElement>(null);
  const opened = useRef(Date.now());
  // The popover focuses its first button (the previous month) once it is placed; the chip's day is where the keys
  // belong. Focus that arrives while it opens moves there; a later click on the month buttons keeps theirs.
  const toDay = (): void => grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  useEffect(() => {
    const id = requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus(),
    );
    return () => cancelAnimationFrame(id);
  }, []);
  const onFocusCapture = (e: React.FocusEvent<HTMLDivElement>): void => {
    const step =
      e.target instanceof Element && e.target.classList.contains("muharrir-due-pop__step");
    if (step && Date.now() - opened.current < 400) toDay();
  };
  if (!chip) return null;
  /** Close, with the caret right after the chip (where typing goes on) and focus back in the editor. */
  const leave = (): void => {
    const now = editor.isMounted ? chipAt(editor.tiptap.state.doc, at) : null;
    if (now) editor.tiptap.commands.setTextSelection(now.to);
    onClose();
    editor.focus();
  };
  const set = (date: string | null, close: boolean): void => {
    editor.commands.updateDue({ at, date });
    redraw((n) => n + 1); // the chip's new value (the popover reads it from the document)
    if (close) leave();
  };
  const pick = (day: string): void => set(time ? `${day}T${time}` : day, true);
  const lead = (month.getDay() - weekStart + 7) % 7;
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - lead);
  const days = Array.from(
    { length: 42 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
  const fmt = (o: Intl.DateTimeFormatOptions, d: Date): string =>
    new Intl.DateTimeFormat(lang, { ...o, calendar: "gregory" }).format(d);
  const step = (n: number): void =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  /** Arrows move between days, in the line's direction; the grid follows into the next month. */
  const onGridKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const moves: Record<string, number> = {
      ArrowLeft: rtl ? 1 : -1,
      ArrowRight: rtl ? -1 : 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const by = moves[e.key];
    const from = e.target instanceof HTMLElement ? e.target.dataset["day"] : undefined;
    if (by === undefined || !from) return;
    e.preventDefault();
    const next = parse(from);
    next.setDate(next.getDate() + by);
    if (next.getMonth() !== month.getMonth())
      setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    const grid = e.currentTarget;
    requestAnimationFrame(() =>
      grid.querySelector<HTMLElement>(`[data-day="${dayValue(next)}"]`)?.focus(),
    );
  };
  return (
    <Popover
      open
      anchor={service.anchorFor(at, chip.to)}
      label={t("due.pick")}
      placement="bottom-start"
      offset={6}
      padding={12}
      onDismiss={(reason) => (reason === "escape" ? leave() : onClose())}
    >
      <div className="muharrir-due-pop" onFocusCapture={onFocusCapture}>
        <div className="muharrir-due-pop__head">
          <button
            type="button"
            className="muharrir-due-pop__step"
            data-side="start"
            aria-label={t("due.previous")}
            onClick={() => step(-1)}
          />
          <span className="muharrir-due-pop__month" aria-live="polite">
            {fmt({ month: "long", year: "numeric" }, month)}
          </span>
          <button
            type="button"
            className="muharrir-due-pop__step"
            data-side="end"
            aria-label={t("due.next")}
            onClick={() => step(1)}
          />
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the day buttons inside */}
        <div ref={grid} className="muharrir-due-pop__grid" onKeyDown={onGridKey}>
          {days.slice(0, 7).map((d) => (
            <span key={`w${d.getDay()}`} className="muharrir-due-pop__weekday" aria-hidden="true">
              {fmt({ weekday: "narrow" }, d)}
            </span>
          ))}
          {days.map((d) => {
            const day = dayValue(d);
            return (
              <button
                key={day}
                type="button"
                className="muharrir-due-pop__day"
                data-day={day}
                data-today={day === today || undefined}
                data-outside={d.getMonth() !== month.getMonth() || undefined}
                aria-pressed={day === value.slice(0, 10)}
                aria-label={fmt({ dateStyle: "full" }, d)}
                tabIndex={day === (value.slice(0, 10) || today) ? 0 : -1}
                onClick={() => pick(day)}
              >
                {fmt({ day: "numeric" }, d)}
              </button>
            );
          })}
        </div>
        <div className="muharrir-due-pop__picks">
          {picks.map((row) => (
            <button
              key={row.id}
              type="button"
              className="muharrir-due-pop__pick"
              aria-pressed={row.value === value.slice(0, 10)}
              onClick={() => pick(row.value)}
            >
              {t(row.id.replace("-", "."))}{" "}
              <span className="muharrir-due-pop__pick-date">{row.detail}</span>
            </button>
          ))}
        </div>
        <DueTime
          editor={editor}
          time={time}
          lang={lang}
          t={t}
          onTime={(hm, close) =>
            set(hm ? `${value.slice(0, 10)}T${hm}` : value.slice(0, 10), close)
          }
        />
        <div className="muharrir-due-pop__foot">
          <button
            type="button"
            className="muharrir-due-pop__remove"
            onClick={() => set(null, true)}
          >
            {t("due.remove")}
          </button>
        </div>
      </div>
    </Popover>
  );
}
