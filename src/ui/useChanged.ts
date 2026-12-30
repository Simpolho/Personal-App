import { useState } from 'react';

/** True while a form's contents differ from what they were when it opened. */
export function useChanged(contents: unknown): boolean {
  const now = JSON.stringify(contents);
  const [start] = useState(now);
  return now !== start;
}
