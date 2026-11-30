import { afterEach, expect, test, vi } from 'vitest';
import { resetViewportAfterKeyboard } from './keyboardReset';

const tick = () => new Promise((r) => setTimeout(r, 10));
let stop = () => {};
afterEach(() => {
  stop();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function boxes() {
  const a = document.createElement('input');
  const b = document.createElement('input');
  document.body.append(a, b);
  return { a, b };
}

test('when the keyboard closes, the page is put back in place', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  stop = resetViewportAfterKeyboard(window);
  const { a } = boxes();
  a.focus();
  a.blur();
  await tick();
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
});

test('moving from one box to the next leaves the page alone', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  stop = resetViewportAfterKeyboard(window);
  const { a, b } = boxes();
  a.focus();
  b.focus();
  await tick();
  expect(scrollTo).not.toHaveBeenCalled();
});
