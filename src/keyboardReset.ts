const isTextBox = (el: Element | null) => el !== null && (el.matches('input, textarea, select') || (el as HTMLElement).isContentEditable);

/**
 * When the keyboard closes, put the page back in place. iOS 26 can leave the visible area shifted
 * after the keyboard, which misplaces where taps land. The page itself never scrolls (each screen's
 * middle does), so returning the window to the top is always safe. Moving from one box to the next
 * keeps the keyboard open and leaves the page alone.
 */
export function resetViewportAfterKeyboard(win: Window = window): () => void {
  const onFocusOut = () => {
    win.setTimeout(() => {
      if (!isTextBox(win.document.activeElement)) win.scrollTo(0, 0);
    }, 0);
  };
  win.document.addEventListener('focusout', onFocusOut);
  return () => win.document.removeEventListener('focusout', onFocusOut);
}
