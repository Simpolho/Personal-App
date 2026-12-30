import { afterEach, beforeEach, expect, test } from 'vitest';
import { selectNumbersOnFocus } from './selectNumbers';

let stop: () => void;
beforeEach(() => {
  stop = selectNumbersOnFocus();
});
afterEach(() => {
  stop();
  document.body.innerHTML = '';
});

const box = (value: string, inputMode?: string) => {
  const el = document.createElement('input');
  if (inputMode) el.setAttribute('inputmode', inputMode);
  el.value = value;
  document.body.append(el);
  return el;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const selected = (el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!);

test('opening a number box selects the number, so typing replaces it', async () => {
  for (const mode of ['decimal', 'numeric']) {
    const el = box('45', mode);
    el.focus();
    el.setSelectionRange(1, 1); // the browser puts the cursor where the finger was
    await wait(10);
    expect(selected(el)).toBe('45');
  }
});
test('the selection is made again if the phone moves the cursor a moment later', async () => {
  const el = box('45', 'decimal');
  el.focus();
  await wait(10);
  el.setSelectionRange(2, 2);
  await wait(200);
  expect(selected(el)).toBe('45');
});
test('what has been typed since is never selected again', async () => {
  const el = box('45', 'decimal');
  el.focus();
  await wait(10);
  el.value = '6';
  el.setSelectionRange(1, 1);
  await wait(200);
  expect(selected(el)).toBe('');
});
test('text boxes are left alone', async () => {
  const el = box('Bench');
  el.focus();
  el.setSelectionRange(2, 2);
  await wait(200);
  expect(selected(el)).toBe('');
});
