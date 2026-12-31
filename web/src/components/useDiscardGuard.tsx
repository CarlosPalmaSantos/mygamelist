import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { useMessages } from "../i18n.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

/**
 * Asks before a form with changes is thrown away: by closing it, by going to another page or by leaving the site.
 * `close` replaces onClose; call `done` once the changes are saved, before closing or navigating.
 */
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const t = useMessages();
  const [closing, setClosing] = useState(false);
  const saved = useRef(false);
  const unsaved = useRef(dirty);
  unsaved.current = dirty;
  const blocker = useBlocker(useCallback(() => unsaved.current && !saved.current, []));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!saved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return {
    close: () => (unsaved.current && !saved.current ? setClosing(true) : onClose()),
    done: () => {
      saved.current = true;
    },
    dialog: (
      <ConfirmDialog
        open={closing || blocker.state === "blocked"}
        title={t.discardTitle}
        text={t.discardText}
        action={t.discard}
        cancel={t.keepEditing}
        onClose={() => {
          setClosing(false);
          if (blocker.state === "blocked") blocker.reset();
        }}
        onConfirm={() => {
          saved.current = true;
          if (blocker.state === "blocked") blocker.proceed();
          else onClose();
        }}
      />
    ),
  };
}
