import { useRef, useState } from 'react';

export const COULD_NOT_SAVE = 'Could not save. Try again.';

/**
 * Runs a screen's save one at a time: a second tap while it's running does nothing. If it fails,
 * `onFail` gets a message to show, and the button works again.
 */
export function useSave(onFail: (message: string) => void): { busy: boolean; run: (save: () => Promise<unknown>) => Promise<void> } {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  async function run(save: () => Promise<unknown>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await save();
    } catch (error) {
      console.error('Could not save', error);
      onFail(COULD_NOT_SAVE);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, run };
}
