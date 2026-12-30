import { useEffect } from 'react';
import { btnDanger, btnPrimary, btnSecondary } from '../styles';

/** In-app confirmation (never window.confirm, which Home Screen web apps handle badly). */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  safe = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** The confirm button deletes or discards nothing, so it isn't red. */
  safe?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  // An open keyboard would cover the question.
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-20 flex items-end justify-center bg-page/80 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]"
    >
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="text-lg font-semibold">{title}</h2>
        {message && <p className="text-muted">{message}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={btnSecondary} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={safe ? btnPrimary : btnDanger} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
