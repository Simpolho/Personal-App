import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { db, resetDb } from '../../db/db';
import { saveExercise, saveRoutine } from '../../db/workouts';
import { renderAt, user } from '../../test/render';

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-23T10:00:00Z'));
});

const forms: [what: string, address: string, box: string, table: 'routines' | 'exercises' | 'foods' | 'recipes'][] = [
  ['routine', '#/routines/new', 'Name', 'routines'],
  ['exercise', '#/exercises/new', 'Name', 'exercises'],
  ['food', '#/foods/new', 'Name', 'foods'],
  ['recipe', '#/recipes/new', 'Recipe name', 'recipes'],
];

test.each(forms)('leaving a half-typed %s asks first', async (_what, address, box, table) => {
  renderAt(address);
  await user.type(await screen.findByLabelText(box), 'Legs');
  await user.click(screen.getByRole('link', { name: 'Back' }));
  const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
  await user.click(within(ask).getByRole('button', { name: 'Keep editing' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText(box)).toHaveValue('Legs');
  await user.click(screen.getByRole('link', { name: 'Back' }));
  await user.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(window.location.hash).not.toBe(address));
  expect(await db.table(table).count()).toBe(0);
});
test.each(forms)('leaving a %s form that was not touched, or was put back as it was, does not ask', async (_what, address, box) => {
  renderAt(address);
  await user.type(await screen.findByLabelText(box), 'L');
  await user.clear(screen.getByLabelText(box));
  await user.click(screen.getByRole('link', { name: 'Back' }));
  await waitFor(() => expect(window.location.hash).not.toBe(address));
  expect(screen.queryByRole('dialog')).toBeNull();
});
test('changing one number of a saved routine is enough to be asked', async () => {
  const bench = await saveExercise({ name: 'Bench', muscle: 'Chest', unit: 'kg', eachSide: false, note: '' });
  const r = await saveRoutine({ name: 'Upper', weekdays: [1], items: [{ exerciseId: bench.id, sets: 3, repsMin: 5, repsMax: 9, rpeTarget: '' }] });
  renderAt(`#/routines/${r.id}`);
  const sets = await screen.findByLabelText('Sets');
  await user.clear(sets);
  await user.type(sets, '4');
  await user.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
});

/** Opens a form the way a person does, from the screen before it, so there is something to swipe back to. */
async function openFromList() {
  window.history.replaceState(null, '', '#/workouts/routines');
  renderAt('#/workouts/routines');
  await user.click(await screen.findByRole('link', { name: 'New routine' }));
  return screen.findByLabelText('Name');
}
const swipeBack = async () => {
  act(() => window.history.back());
  await new Promise((r) => setTimeout(r, 60));
};
test('swiping back from a half-typed form asks too, and nothing is lost meanwhile', async () => {
  await user.type(await openFromList(), 'Legs');
  await swipeBack();
  await user.click(within(await screen.findByRole('dialog', { name: 'Leave without saving?' })).getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Name')).toHaveValue('Legs');
  expect(window.location.hash).toBe('#/routines/new');
  await swipeBack(); // again: it asks every time
  await user.click(await screen.findByRole('button', { name: 'Discard' }));
  expect(await screen.findByRole('heading', { name: 'Routines and exercises' })).toBeInTheDocument();
  expect(await db.routines.count()).toBe(0);
});
test('swiping back from an untouched form just goes back, and saving still works after a swipe was undone', async () => {
  await openFromList();
  await swipeBack();
  expect(await screen.findByRole('heading', { name: 'Routines and exercises' })).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'New routine' }));
  await user.type(await screen.findByLabelText('Name'), 'Legs');
  await swipeBack();
  await user.click(await screen.findByRole('button', { name: 'Keep editing' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('link', { name: 'Legs' })).toBeInTheDocument();
  expect(window.location.hash).toBe('#/workouts/routines');
});
test('a question closes the keyboard, which would cover it', async () => {
  const name = await openFromList();
  await user.type(name, 'Legs');
  expect(name).toHaveFocus();
  await swipeBack(); // unlike a tap on Back, a swipe leaves the box focused
  await screen.findByRole('dialog');
  expect(name).not.toHaveFocus();
});
test('a question is a layer of the screen itself: over the header and footer, not inside the part that scrolls', async () => {
  const name = await openFromList();
  await user.type(name, 'Legs');
  await user.click(screen.getByRole('link', { name: 'Back' }));
  const question = await screen.findByRole('dialog');
  expect(question.closest('main')).toBeNull();
  expect(question.parentElement).toContainElement(screen.getByRole('link', { name: 'Back' }));
});
