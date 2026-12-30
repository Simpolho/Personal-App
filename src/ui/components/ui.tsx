import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { setBackGuard } from '../backGuard';
import { LayerHost } from '../layer';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * A screen exactly the display's height: the header and footer are ordinary rows and only the
 * middle scrolls. Nothing is pinned (fixed or sticky): after the keyboard closes, iOS 26 can draw a
 * pinned bar in one place while its taps land in another, so Done and Back stopped responding.
 * Questions (ConfirmDialog) are drawn into the frame too, over its rows.
 */
export function ScreenFrame({ header, footer, children }: { header: ReactNode; footer?: ReactNode; children?: ReactNode }) {
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  return (
    <LayerHost value={frame}>
      <div ref={setFrame} className="relative mx-auto flex h-dvh max-w-md flex-col">
        <header className="shrink-0 border-b border-line bg-page pt-[env(safe-area-inset-top)]">{header}</header>
        <main
          className={`relative min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 ${footer ? 'pb-6' : 'pb-[calc(env(safe-area-inset-bottom)+1.5rem)]'}`}
        >
          {children}
        </main>
        {footer && (
          <div className="shrink-0 border-t border-line bg-page px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">{footer}</div>
        )}
      </div>
    </LayerHost>
  );
}

/**
 * A screen with a title and an optional Back. With `unsaved` (a form with changes), Back and swiping
 * back ask before leaving, so nothing typed is lost by accident.
 */
export function Screen({
  title,
  back,
  unsaved = false,
  footer,
  children,
}: {
  title: string;
  back?: string;
  unsaved?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  // A swipe from the edge moves through the phone's history without asking anyone. While there are
  // changes, the router isn't told, the step is undone, and the question is asked.
  useEffect(() => {
    if (!unsaved) return;
    const place = (state: unknown) => (state as { idx?: number } | null)?.idx; // the router numbers every step
    const here = place(window.history.state);
    setBackGuard((event) => {
      event.stopImmediatePropagation();
      const there = place(event.state);
      if (there === here) return; // back on the form
      window.history.go(here !== undefined && there !== undefined ? here - there : 1);
      setLeaving(true);
    });
    return () => setBackGuard(null);
  }, [unsaved]);

  return (
    <ScreenFrame
      footer={footer}
      header={
        <div className="flex min-h-12 items-center gap-1 px-2">
          {back !== undefined && (
            <Link
              to={back}
              aria-label="Back"
              className="flex size-11 items-center justify-center text-2xl text-accent-soft"
              onClick={(e) => {
                if (!unsaved) return;
                e.preventDefault();
                setLeaving(true);
              }}
            >
              <span aria-hidden="true">‹</span>
            </Link>
          )}
          <h1 className="flex-1 truncate px-2 text-lg font-semibold">{title}</h1>
        </div>
      }
    >
      {children}
      {leaving && back !== undefined && (
        <ConfirmDialog
          title="Leave without saving?"
          message="What you changed here will be lost."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onCancel={() => setLeaving(false)}
          onConfirm={() => navigate(back)}
        />
      )}
    </ScreenFrame>
  );
}

/** A labelled form control. The label wraps the control, so tapping the text focuses it. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}
