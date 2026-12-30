/**
 * Switches to a new version of the app as soon as that is safe. The service worker downloads a new
 * version by itself and takes over, but the page that is open keeps running the old one; without
 * this, an update only showed after closing and opening the app twice.
 */

let ready = false;
let restart = () => window.location.reload();
const listeners = new Set<() => void>();

/** True when a new version is in place and only a restart is missing. */
export const isUpdateReady = (): boolean => ready;
export const restartIntoUpdate = (): void => restart();

export function onUpdateReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setReady(value: boolean) {
  ready = value;
  listeners.forEach((listener) => listener());
}

const KEY = 'restartedForUpdateAt';
/** For some minutes after publishing, the server can hand out both versions; this keeps the app from restarting between them. */
const QUIET_MS = 60_000;

function mayRestart(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < QUIET_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch {
    return false; // can't tell when the last one was
  }
}

const onHome = () => /^#?\/?$/.test(window.location.hash);
const onScreen = () => document.visibilityState !== 'hidden';

/**
 * Registers the service worker, looks for a new version whenever the app comes back on screen, and
 * restarts into it when nothing can be lost: on Home, and before anything has been touched since the
 * app came on screen, and at most once a minute. Otherwise Home shows that an update is ready.
 */
export function watchForUpdates({
  workers = navigator.serviceWorker as ServiceWorkerContainer | undefined,
  reload = () => window.location.reload(),
}: { workers?: ServiceWorkerContainer; reload?: () => void } = {}): () => void {
  if (!workers) return () => {};
  restart = reload;
  let registration: ServiceWorkerRegistration | undefined;
  let hadVersion = workers.controller !== null;
  let touched = false;

  const onTouch = () => {
    touched = true;
  };
  const onTakeOver = () => {
    // The very first install also takes over; that isn't an update.
    if (!hadVersion) {
      hadVersion = true;
      return;
    }
    if (onHome() && onScreen() && !touched && mayRestart()) reload();
    else setReady(true);
  };
  const onVisibility = () => {
    if (!onScreen()) return;
    touched = false;
    if (ready && onHome() && mayRestart()) reload();
    else registration?.update().catch(() => {}); // offline: next time
  };

  workers.addEventListener('controllerchange', onTakeOver);
  document.addEventListener('pointerdown', onTouch, true);
  document.addEventListener('keydown', onTouch, true);
  document.addEventListener('visibilitychange', onVisibility);
  workers.register('./sw.js', { scope: './' }).then(
    (r) => {
      registration = r;
    },
    (error: unknown) => console.error('Could not set up offline use', error),
  );
  return () => {
    workers.removeEventListener('controllerchange', onTakeOver);
    document.removeEventListener('pointerdown', onTouch, true);
    document.removeEventListener('keydown', onTouch, true);
    document.removeEventListener('visibilitychange', onVisibility);
    setReady(false);
  };
}
