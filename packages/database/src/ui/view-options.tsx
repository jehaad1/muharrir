import { Icon } from "@muharrir/react";
import { useState } from "react";
import { useDatabaseUI } from "./context.tsx";
import { Panel } from "./panel.tsx";

/** The settings of one view (which fields a chart or a timeline reads) behind one quiet button in its header. */
export function ViewOptions({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const { t, dir } = useDatabaseUI();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="muharrir-btn muharrir-db-choice"
        data-look="quiet"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {t("database.viewOptions")}
        <Icon name="chevron-down" />
      </button>
      {open ? (
        <Panel
          anchor={anchor}
          dir={dir}
          label={t("database.viewOptions")}
          onDismiss={() => setOpen(false)}
        >
          <div className="muharrir-db-dialog">{children}</div>
        </Panel>
      ) : null}
    </>
  );
}
