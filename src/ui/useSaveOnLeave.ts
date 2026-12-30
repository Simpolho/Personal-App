import { useEffect, useRef } from 'react';

/**
 * For a box that saves when it is left. A swipe back takes the whole screen away without the box
 * ever being left, so what was typed is saved then too. `typed` notes the text; `left` saves it.
 */
export function useSaveOnLeave(save: (text: string) => void): { typed: (text: string) => void; left: () => void } {
  const pending = useRef<string | null>(null);
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  const left = () => {
    const text = pending.current;
    pending.current = null;
    if (text !== null) latest.current(text);
  };
  useEffect(
    () => () => {
      if (pending.current !== null) latest.current(pending.current);
    },
    [],
  );
  return {
    typed: (text) => {
      pending.current = text;
    },
    left,
  };
}
