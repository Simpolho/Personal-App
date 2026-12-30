import { screen, waitFor, within } from '@testing-library/react';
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
