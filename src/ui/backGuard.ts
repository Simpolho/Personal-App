type Guard = (event: PopStateEvent) => void;
let guard: Guard | null = null;

/**
 * Lets one screen decide what happens on a swipe back (or forward) before the router hears of it.
 * This listener is added when the app's code loads, so it always runs before the router's own.
 */
window.addEventListener('popstate', (event) => guard?.(event), true);

export function setBackGuard(next: Guard | null): void {
  guard = next;
}
