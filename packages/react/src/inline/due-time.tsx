import { dueMenuRows, type MuharrirEditor } from "@muharrir/core";
import { useEffect, useId, useRef, useState } from "react";

/** Props of {@link DueTime}. */
export interface DueTimeProps {
  readonly editor: MuharrirEditor;
  /** The chip's time, `HH:mm`, or `""` for a day without one. */
  readonly time: string;
  /** The locale times are written in (the reader's digits and clock). */
  readonly lang: string;
  readonly t: (key: string) => string;
  /** Set the time (`""` clears it); `close` when the person is done (Enter). */
  readonly onTime: (time: string, close: boolean) => void;
}

/** Quick times: the morning, noon, the end of the working day, the evening. */
// module-state-ok: immutable list
const QUICK: readonly string[] = ["09:00", "12:00", "17:00", "20:00"];
const DIGITS = /^[0-9٠-٩]{1,2}(?:[:.][0-9٠-٩]{2})?$/u;

/**
 * Read a typed time with the due reader ("5pm", "17:30", "٥م", "الساعة ٥", a bare "5" as the next 5 o'clock): `HH:mm`,
 * or `null` when the words are not a time. Only the whole input counts.
 */
export function readTime(editor: MuharrirEditor, text: string): string | null {
  const words = text.trim();
  if (!words || !editor.isMounted) return null;
  const tries = DIGITS.test(words) ? [words, `at ${words}`, `الساعة ${words}`] : [words];
  for (const q of tries) {
    const row = dueMenuRows(editor.tiptap.state, q)?.find((r) => r.id === "due-read");
    if (row && row.raw === q && row.value.length > 10) return row.value.slice(11);
  }
  return null;
}

/** `HH:mm` in the reader's clock and digits ("5:30 PM", "٥:٣٠ م"); `short` drops ":00" on a 12-hour clock. */
export function showTime(time: string, lang: string, short = false): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  try {
    // "9 AM" on a 12-hour clock; a 24-hour clock keeps its minutes ("09:00", never a bare "09").
    const hour = new Intl.DateTimeFormat(lang, { hour: "numeric" });
    const o: Intl.DateTimeFormatOptions =
      short && m === 0 && hour.resolvedOptions().hour12
        ? { hour: "numeric" }
        : { hour: "numeric", minute: "2-digit" };
    return new Intl.DateTimeFormat(lang, o).format(new Date(2000, 0, 1, h, m));
  } catch {
    return time;
  }
}

/**
 * The popover's time: a short field that reads what is typed the way chips do, shows the result in the reader's clock,
 * and quick times beside it. Enter applies (and closes); a cleared field leaves the day alone; "No time" clears the time and hands focus back to the editor, as Escape does. The field never
 * shares its row: the reading is a quiet hint inside it, at its end in either direction.
 */
export function DueTime({ editor, time, lang, t, onTime }: DueTimeProps): React.JSX.Element {
  const [draft, setDraft] = useState(() => (time ? showTime(time, lang) : ""));
  const [typed, setTyped] = useState(false);
  const hint = useId();
  // Enter applies and closes; the blur that follows must not apply again.
  const done = useRef(false);
  // A click that gives the field focus must keep the whole value selected (the mouse-up would put the caret in it).
  const arriving = useRef(false);
  // A time set from outside (a quick time, another device) shows in the field.
  useEffect(() => {
    setDraft(time ? showTime(time, lang) : "");
    setTyped(false);
    done.current = false;
  }, [time, lang]);
  const read = typed ? readTime(editor, draft) : null;
  const bad = typed && draft.trim() !== "" && read === null;
  const apply = (close: boolean): void => {
    // Words that are not a time stay in the field, with the hint, until they are.
    const next = !typed ? time : draft.trim() === "" ? "" : read;
    if (done.current || next === null || (!typed && !close)) return;
    done.current = close;
    onTime(next, close);
  };
  return (
    <div className="muharrir-due-pop__time">
      <div className="muharrir-due-pop__time-row">
        <input
          type="text"
          className="muharrir-due-pop__time-field"
          aria-label={t("due.time")}
          aria-describedby={hint}
          aria-invalid={bad || undefined}
          placeholder={t("due.addTime")}
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(e) => {
            setDraft(e.currentTarget.value);
            setTyped(true);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            apply(true);
          }}
          onFocus={(e) => e.currentTarget.select()}
          onMouseDown={(e) => {
            arriving.current = !e.currentTarget.matches(":focus");
          }}
          onMouseUp={(e) => {
            if (!arriving.current) return;
            arriving.current = false;
            e.preventDefault();
          }}
          onBlur={() => apply(false)}
        />
        {/* The reading sits inside the field at its end; a time that cannot be read says so below it. */}
        <span
          id={hint}
          className="muharrir-due-pop__time-read"
          data-bad={bad || undefined}
          aria-live="polite"
        >
          {bad ? t("due.badTime") : read && read !== time ? showTime(read, lang) : ""}
        </span>
      </div>
      <div className="muharrir-due-pop__times">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            className="muharrir-due-pop__pick"
            aria-pressed={q === time}
            onClick={() => onTime(q, false)}
          >
            {showTime(q, lang, true)}
          </button>
        ))}
        {time ? (
          <button
            type="button"
            className="muharrir-due-pop__pick"
            data-clear=""
            onClick={() => onTime("", true)}
          >
            {t("due.noTime")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
