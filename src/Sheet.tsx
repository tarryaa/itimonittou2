import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  closeLabel?: string;
  footer?: ReactNode;
  bodyInert?: boolean;
};

export default function Sheet({
  title,
  onClose,
  children,
  className = "",
  closeLabel = "閉じる",
  footer,
  bodyInert,
}: Props) {
  const back = useRef<HTMLDivElement>(null);
  const closeAction = useRef(onClose);
  useLayoutEffect(() => {
    closeAction.current = onClose;
  });
  useLayoutEffect(() => {
    const backdrop = back.current!;
    const dialog = backdrop.querySelector<HTMLElement>('[role="dialog"]')!;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    // A restore preview becomes the active sheet above Settings. Preserve previous
    // inert and scroll-lock values so that dismissing it returns to Settings.
    const siblings = Array.from(backdrop.parentElement!.children)
      .filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement &&
          el !== backdrop &&
          !el.matches('[role="alert"], [role="status"]'),
      )
      .map((el) => ({ el, wasInert: el.inert }));
    siblings.forEach(({ el }) => {
      el.inert = true;
    });
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    dialog.focus({ preventScroll: true });
    function handleKey(event: KeyboardEvent) {
      if (backdrop.inert) return;
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        closeAction.current();
      }
      if (event.key !== "Tab") return;
      const targets = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]',
        ),
      ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length && !el.closest("[inert]"));
      // Import validation can raise a dismissible alert while this sheet is open.
      const dismiss = document.querySelector<HTMLElement>(
        ".error-banner button",
      );
      if (dismiss) targets.push(dismiss);
      const current = document.activeElement;
      if (!targets.length) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && (current === dialog || current === targets[0])) {
        event.preventDefault();
        targets.at(-1)!.focus();
      } else if (!event.shiftKey && current === targets.at(-1)) {
        event.preventDefault();
        targets[0].focus();
      } else if (!event.shiftKey && current === targets.at(-2) && dismiss) {
        event.preventDefault();
        dismiss.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      siblings.forEach(({ el, wasInert }) => {
        el.inert = wasInert;
      });
      document.documentElement.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div
      className="modal-backdrop sheet-backdrop"
      ref={back}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`modal study-sheet ${className}`}
      >
        <header className="modal-header">
          <h2>{title}</h2>
          <button
            type="button"
            aria-label={closeLabel}
            className="icon-button"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <div className="modal-body" inert={bodyInert}>{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </section>
    </div>
  );
}
