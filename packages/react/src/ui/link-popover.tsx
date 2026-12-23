import { describeLinkHost, isAllowedUrl, type LinkHost } from "@muharrir/core";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { alongside } from "../geometry/alongside.ts";
import { createPositionService } from "../geometry/position-service.ts";
import { Popover } from "./popover.tsx";
import { Button } from "./primitives.tsx";

/** Props of {@link LinkPopover}. */
export interface LinkPopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

/** Set / edit / remove the link at the selection. Validates against the same URL policy the schema enforces. */
export function LinkPopover({ open, onClose }: LinkPopoverProps): React.JSX.Element | null {
  const { editor, rootRef, portalHost } = useEditorContext();
  const t = editor.t;
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const service = useMemo(
    () => createPositionService(() => (editor.isMounted ? editor.tiptap.view : null)),
    [editor],
  );
  const range = useRef({ from: 0, to: 0 });
  // EC-LNK-03: the host people would read (punycode decoded) and a warning for look-alike hosts; the matcher is lazy.
  const [host, setHost] = useState<LinkHost | null>(null);
  useEffect(() => {
    if (!open || !isAllowedUrl(url.trim())) return setHost(null);
    let live = true;
    const timer = setTimeout(
      () => void describeLinkHost(url.trim()).then((h) => live && setHost(h)),
      150,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, url]);

  // Capture the selection and current href once per opening: focus leaves the editor while the field is used.
  const [anchor, setAnchor] = useState<ReturnType<typeof service.anchorFor> | null>(null);
  useEffect(() => {
    if (!open || !editor.isMounted) {
      setAnchor(null);
      return;
    }
    const { from, to } = editor.selection.get();
    range.current = { from, to };
    setUrl(editor.activeState().linkHref ?? "");
    setInvalid(false);
    // The selection toolbar stays up beside the popover (it holds the words' formatting): the popover clears it too.
    const root = rootRef.current;
    const host = root ? portalHost(root).element : null;
    const bubble = (): Element | null => host?.querySelector(".muharrir-bubble") ?? null;
    setAnchor(alongside(service.anchorFor(from, to), bubble));
    if (!host) return;
    // The toolbar moves on its own schedule (a scroll, a reflow): measure again whenever it has moved (EC-OVL-04).
    const watch = new MutationObserver((records) => {
      if (records.some((r) => (r.target as Element).classList.contains("muharrir-bubble")))
        // as-ok: attribute records
        setAnchor((a) => (a ? { ...a } : a));
    });
    watch.observe(host, { subtree: true, attributes: true, attributeFilter: ["style"] });
    return () => watch.disconnect();
  }, [open, editor, service, rootRef, portalHost]);

  const close = (): void => {
    onClose();
    editor.focus();
  };
  const apply = (e: FormEvent): void => {
    e.preventDefault();
    const href = url.trim();
    if (href === "") {
      remove();
      return;
    }
    if (!isAllowedUrl(href, { schemes: ["http", "https", "mailto", "tel"] })) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    const { from, to } = range.current;
    editor.selection.set(from, to);
    editor.focus();
    if (from === to && !editor.isActive("link")) editor.commands.insertLink({ href });
    else editor.commands.setLink({ href });
    onClose();
  };
  const remove = (): void => {
    const { from, to } = range.current;
    editor.selection.set(from, to);
    editor.focus();
    editor.commands.unsetLink();
    onClose();
  };
  const hasLink = editor.activeState().linkHref !== null;

  return (
    <Popover
      open={open}
      anchor={anchor}
      onDismiss={close}
      placement="bottom-start"
      label={t.t("mark.link")}
    >
      <form className="muharrir-field" onSubmit={apply} noValidate>
        <div className="muharrir-row">
          <input
            ref={input}
            className="muharrir-input"
            type="url"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://"
            aria-label={t.t("link.url")}
            aria-invalid={invalid}
            aria-describedby={invalid ? "muharrir-link-error" : undefined}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setInvalid(false);
            }}
          />
          <Button type="submit" variant="primary">
            {t.t("common.confirm")}
          </Button>
          {hasLink ? (
            <Button type="button" onClick={remove}>
              {t.t("common.remove")}
            </Button>
          ) : null}
        </div>
        {host && (host.unicode !== host.host || host.warning) ? (
          <div className="muharrir-field-hint" dir="ltr">
            <bdi>{host.unicode}</bdi>
            {host.warning ? (
              <span className="muharrir-chip" data-tone="warning" role="status" dir="auto">
                {t.t("link.hostMixed")}
              </span>
            ) : null}
          </div>
        ) : null}
        {invalid ? (
          <div id="muharrir-link-error" className="muharrir-field-error" role="alert">
            {t.t("link.invalid")}
          </div>
        ) : null}
      </form>
    </Popover>
  );
}
