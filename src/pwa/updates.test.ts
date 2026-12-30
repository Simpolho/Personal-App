import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { isUpdateReady, onUpdateReady, watchForUpdates } from './updates';

/** Stands in for the browser's service worker container. */
class FakeWorkers extends EventTarget {
  controller: object | null;
  update = vi.fn(async () => {});
  register = vi.fn(async () => ({ update: this.update }));
  constructor(controlled: boolean) {
    super();
    this.controller = controlled ? {} : null;
  }
  /** A new version finished downloading and took over. */
  takeOver() {
    this.controller = {};
    this.dispatchEvent(new Event('controllerchange'));
  }
}

let stop = () => {};
const reload = vi.fn();
const start = async (workers: FakeWorkers) => {
  stop = watchForUpdates({ workers: workers as unknown as ServiceWorkerContainer, reload });
  await Promise.resolve(); // registered
};
const show = (visible: boolean) => {
  Object.defineProperty(document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
};
const touch = () => document.dispatchEvent(new Event('pointerdown'));

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  window.location.hash = '#/';
});
afterEach(() => {
  stop();
  Reflect.deleteProperty(document, 'visibilityState');
});

test('a new version that arrives just after opening the app is switched to at once', async () => {
  const workers = new FakeWorkers(true);
  await start(workers);
  expect(workers.register).toHaveBeenCalledWith('./sw.js', { scope: './' });
  workers.takeOver();
  expect(reload).toHaveBeenCalledTimes(1);
});
test('the first install is not an update', async () => {
  const workers = new FakeWorkers(false);
  await start(workers);
  workers.takeOver();
  expect(reload).not.toHaveBeenCalled();
  expect(isUpdateReady()).toBe(false);
});
test('once the app is being used, it waits and says an update is ready', async () => {
  const workers = new FakeWorkers(true);
  const told = vi.fn();
  await start(workers);
  const off = onUpdateReady(told);
  touch();
  workers.takeOver();
  expect(reload).not.toHaveBeenCalled();
  expect(isUpdateReady()).toBe(true);
  expect(told).toHaveBeenCalledTimes(1);
  off();
});
test('away from Home it waits, so nothing half typed is lost', async () => {
  const workers = new FakeWorkers(true);
  await start(workers);
  window.location.hash = '#/foods/new';
  workers.takeOver();
  expect(reload).not.toHaveBeenCalled();
  show(false);
  show(true); // back from looking at a label, say
  expect(reload).not.toHaveBeenCalled();
  expect(isUpdateReady()).toBe(true);
});
test('coming back to the app looks for a new version, and on Home switches to one that is waiting', async () => {
  const workers = new FakeWorkers(true);
  await start(workers);
  show(false);
  expect(workers.update).not.toHaveBeenCalled();
  show(true);
  expect(workers.update).toHaveBeenCalledTimes(1);
  touch();
  workers.takeOver();
  expect(reload).not.toHaveBeenCalled();
  show(false);
  show(true);
  expect(reload).toHaveBeenCalledTimes(1);
});
test('it restarts by itself at most once a minute, in case the server is still switching between versions', async () => {
  vi.setSystemTime(new Date('2026-11-23T10:00:00Z'));
  await start(new FakeWorkers(true));
  stop();
  const first = new FakeWorkers(true);
  await start(first);
  first.takeOver();
  expect(reload).toHaveBeenCalledTimes(1);
  stop(); // the page restarted
  const second = new FakeWorkers(true);
  await start(second);
  second.takeOver();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(isUpdateReady()).toBe(true); // Home offers it instead
  vi.setSystemTime(new Date('2026-11-23T10:02:00Z'));
  show(false);
  show(true);
  expect(reload).toHaveBeenCalledTimes(2);
});
test('without a connection, or where there are no service workers, nothing breaks', async () => {
  const workers = new FakeWorkers(true);
  workers.update.mockRejectedValue(new TypeError('offline'));
  await start(workers);
  show(true);
  await Promise.resolve();
  stop();
  stop = watchForUpdates({ workers: undefined, reload });
  show(true);
  expect(reload).not.toHaveBeenCalled();
});
