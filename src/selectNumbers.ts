/** iPhone can place the cursor a moment after the box opens, so the number is selected again then. */
const AGAIN_MS = 120;

/**
 * Opening a number box selects the number in it, so typing replaces it: 65 typed over 45 gives 65,
 * not 6545. It waits for the tap to finish, which puts the cursor where the finger was. Tapping a
 * box that is already open moves the cursor as usual, to change a single digit. A box marked
 * `data-keep-digits` (a long barcode, corrected rather than replaced) is left alone.
 */
export function selectNumbersOnFocus(win: Window = window): () => void {
  const onFocusIn = (event: FocusEvent) => {
    const box = event.target as HTMLInputElement;
    if (!box.matches?.('input[inputmode="decimal"], input[inputmode="numeric"]') || 'keepDigits' in box.dataset) return;
    const before = box.value;
    const select = () => {
      if (win.document.activeElement === box && box.value === before) box.setSelectionRange(0, before.length);
    };
    win.setTimeout(select, 0);
    win.setTimeout(select, AGAIN_MS);
  };
  win.document.addEventListener('focusin', onFocusIn);
  return () => win.document.removeEventListener('focusin', onFocusIn);
}
