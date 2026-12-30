import { btnDanger, btnPrimary, btnSecondary } from '../styles';
import { Question } from './Question';

/** In-app confirmation: one way to go on, one way back. */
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
  return (
    <Question title={title}>
      {message && <p className="text-muted">{message}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className={safe ? btnPrimary : btnDanger} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Question>
  );
}
