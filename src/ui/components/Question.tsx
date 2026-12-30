import { useContext, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LayerHost } from '../layer';

/**
 * A question at the bottom of the screen, over the rest of it (never window.confirm, which Home
 * Screen web apps handle badly). It covers the whole screen as part of it, not pinned to the
 * display: see ScreenFrame. `children` are the text and the buttons.
 */
export function Question({ title, children }: { title: string; children: ReactNode }) {
  // An open keyboard would cover the question.
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);
  const host = useContext(LayerHost);
  if (!host) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="absolute inset-0 z-20 flex items-end justify-center bg-page/80 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]"
    >
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>,
    host,
  );
}
