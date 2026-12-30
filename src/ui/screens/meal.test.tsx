import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { db, resetDb } from '../../db/db';
import { createMeal, getDay, logFood, quickAdd } from '../../db/log';
import { saveFood } from '../../db/foods';
import { listTemplates, saveMealAsTemplate } from '../../db/templates';
import { renderAt, user } from '../../test/render';

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-16T10:00:00Z'));
  await db.tableFoods.put({ id: 'usda:173904', name: 'Oats', source: 'usda', basis: '100g', nutrients: { kcal: 379, protein: 13.2 }, servings: [], searchKey: 'oats' });
});

test('rename, retime, save as saved meal, repeat it', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Protein bar', { kcal: 210 });
  const first = renderAt(`#/meal/${m.id}`);

  const name = await screen.findByLabelText('Meal name');
  await user.clear(name);
  await user.type(name, 'Pre-workout');
  await user.tab();
  fireEvent.change(screen.getByLabelText('Time'), { target: { value: '17:30' } });
  await waitFor(async () =>
    expect((await getDay('2026-11-16')).meals[0].meal).toMatchObject({ name: 'Pre-workout', time: '17:30' }));
  expect(await screen.findByRole('heading', { name: 'Pre-workout' })).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Save as saved meal' }));
  const savedName = await screen.findByLabelText('Saved meal name');
  expect(savedName).toHaveValue('Pre-workout');
  await user.clear(savedName);
  await user.type(savedName, 'Snack');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(async () => expect((await listTemplates()).map((t) => t.name)).toEqual(['Snack']));
  first.unmount();

  vi.setSystemTime(new Date('2026-11-17T16:00:00Z'));
  renderAt('#/day/2026-11-17');
  await user.click(await screen.findByRole('button', { name: 'Log food' }));
  await user.click(screen.getByRole('button', { name: 'Repeat a saved meal' }));
  await user.click(await screen.findByRole('button', { name: /^Snack/ }));
  await waitFor(async () => {
    const day = await getDay('2026-11-17');
    expect(day.meals.map((x) => x.meal.name)).toEqual(['Snack']);
    expect(day.totals).toEqual({ kcal: 210 });
  });
  expect(await screen.findByText('Tue 17 Nov')).toBeInTheDocument();
});
test('deleting a meal asks first and removes it', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, undefined, { kcal: 300 });
  renderAt(`#/meal/${m.id}`);
  await user.click(await screen.findByRole('button', { name: 'Delete meal' }));
  expect((await getDay('2026-11-16')).meals).toHaveLength(1); // nothing happens until confirmed
  await user.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(async () => expect((await getDay('2026-11-16')).meals).toEqual([]));
  expect(await screen.findByText('Mon 16 Nov')).toBeInTheDocument();
});
test('cancelling the delete keeps the meal', async () => {
  const m = await createMeal('2026-11-16');
  renderAt(`#/meal/${m.id}`);
  await user.click(await screen.findByRole('button', { name: 'Delete meal' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((await getDay('2026-11-16')).meals).toHaveLength(1);
});
test('tap an entry to change its amount (comma decimals work) or delete it', async () => {
  const m = await createMeal('2026-11-16');
  await logFood(m.id, 'usda:173904', 80, 'g');
  renderAt(`#/meal/${m.id}`);
  await user.click(await screen.findByText('Oats'));
  const amount = await screen.findByLabelText('Amount');
  expect(amount).toHaveValue('80');
  await user.clear(amount);
  await user.type(amount, '40,5');
  await user.click(screen.getByRole('button', { name: 'Save amount' }));
  await waitFor(async () => {
    const entry = (await getDay('2026-11-16')).meals[0].entries[0];
    expect(entry.amount).toBe(40.5);
    expect(entry.nutrientsSnapshot.kcal).toBeCloseTo(153.495);
  });
  await user.click(await screen.findByText('Oats'));
  await user.click(await screen.findByRole('button', { name: 'Delete entry' }));
  expect((await getDay('2026-11-16')).meals[0].entries).toHaveLength(1); // asks first
  await user.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(async () => expect((await getDay('2026-11-16')).meals[0].entries).toEqual([]));
});
test('Done on a meal from today goes to Home', async () => {
  const m = await createMeal('2026-11-16');
  renderAt(`#/meal/${m.id}`);
  await user.click(await screen.findByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('link', { name: 'Food log' })).toBeInTheDocument();
});
test('Done on a meal from an earlier day goes back to that day', async () => {
  const m = await createMeal('2026-11-15');
  renderAt(`#/meal/${m.id}`);
  await user.click(await screen.findByRole('button', { name: 'Done' }));
  expect(await screen.findByText('Sun 15 Nov')).toBeInTheDocument();
});
test('cancelling an entry delete keeps it', async () => {
  const m = await createMeal('2026-11-16');
  await logFood(m.id, 'usda:173904', 80, 'g');
  renderAt(`#/meal/${m.id}`);
  await user.click(await screen.findByText('Oats'));
  await user.click(await screen.findByRole('button', { name: 'Delete entry' }));
  expect(await screen.findByRole('dialog', { name: 'Delete “Oats”?' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((await getDay('2026-11-16')).meals[0].entries).toHaveLength(1);
});
test('a new meal left without adding anything does not stay on the day', async () => {
  renderAt('#/day/2026-11-16');
  await user.click(await screen.findByRole('button', { name: 'Log food' }));
  await user.click(screen.getByRole('button', { name: 'New meal' }));
  await screen.findByPlaceholderText('Search foods');
  await user.click(screen.getByRole('link', { name: 'Back' }));
  await user.click(await screen.findByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('link', { name: 'Food log' })).toBeInTheDocument(); // Home
  await waitFor(async () => expect((await getDay('2026-11-16')).meals).toEqual([]));
  await user.click(screen.getByRole('link', { name: 'Food log' }));
  expect(await screen.findByText('Nothing logged yet.')).toBeInTheDocument();
});
test('a meal screen of today, reopened the next morning, moves to the new day', async () => {
  vi.setSystemTime(new Date('2026-11-16T22:00:00Z'));
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, undefined, { kcal: 300 });
  renderAt(`#/meal/${m.id}`);
  await screen.findByRole('button', { name: 'Done' });
  vi.setSystemTime(new Date('2026-11-17T08:00:00Z'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await screen.findByText('Tue 17 Nov')).toBeInTheDocument();
});
test('a meal screen of an earlier day stays put when the app is reopened', async () => {
  const m = await createMeal('2026-11-10');
  renderAt(`#/meal/${m.id}`);
  await screen.findByRole('button', { name: 'Done' });
  vi.setSystemTime(new Date('2026-11-17T08:00:00Z'));
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
});
test('saving a meal under a name already used asks before replacing the saved one', async () => {
  const before = await createMeal('2026-11-15');
  await quickAdd(before.id, 'Eggs', { kcal: 200 });
  await saveMealAsTemplate(before.id, 'Breakfast');
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Skyr', { kcal: 90 });
  renderAt(`#/meal/${m.id}`);
  const save = async () => {
    await user.click(await screen.findByRole('button', { name: 'Save as saved meal' }));
    await user.clear(await screen.findByLabelText('Saved meal name'));
    await user.type(screen.getByLabelText('Saved meal name'), 'breakfast');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    return screen.findByRole('dialog', { name: 'Replace “Breakfast”?' });
  };
  const foods = async () => (await listTemplates()).map((t) => [t.name, t.items.map((i) => (i.kind === 'quick' ? i.name : i.kind))]);
  await user.click(within(await save()).getByRole('button', { name: 'Cancel' }));
  expect(await foods()).toEqual([['Breakfast', ['Eggs']]]);
  expect(screen.getByLabelText('Saved meal name')).toHaveValue('breakfast'); // still open, to choose another name
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace' }));
  await waitFor(async () => expect(await foods()).toEqual([['breakfast', ['Skyr']]]));
  expect(await screen.findByRole('status')).toHaveTextContent('Saved as “breakfast”');
});
test('a saved meal that cannot be repeated says which food is the problem', async () => {
  const bread = await saveFood({ name: 'Bread', basis: '100g', nutrients: { kcal: 250 }, servings: [{ label: '1 slice', grams: 30 }] });
  const m = await createMeal('2026-11-16');
  await logFood(m.id, bread.id, 2, '1 slice');
  await saveMealAsTemplate(m.id, 'Toast');
  await db.foods.put({ ...bread, servings: [] });
  renderAt('#/day/2026-11-17/templates');
  await user.click(await screen.findByRole('button', { name: /^Toast/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('“Toast” wasn\'t added: Bread no longer has the serving “1 slice”.');
  expect((await getDay('2026-11-17')).meals).toEqual([]);
});
test('a meal name still being typed is kept when the screen is left by a swipe', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Eggs', { kcal: 200 });
  window.history.replaceState(null, '', '#/day/2026-11-16');
  renderAt('#/day/2026-11-16');
  await user.click(await screen.findByRole('link', { name: /Meal 1/ }));
  const name = await screen.findByLabelText('Meal name');
  await user.clear(name);
  await user.type(name, 'Breakfast');
  act(() => window.history.back());
  expect(await screen.findByRole('heading', { name: 'Breakfast · 10:00' })).toBeInTheDocument();
});
test('a meal name that was emptied, or only looked at, stays as it was', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Eggs', { kcal: 200 });
  const view = renderAt(`#/meal/${m.id}`);
  await user.clear(await screen.findByLabelText('Meal name'));
  await user.tab();
  expect(screen.getByLabelText('Meal name')).toHaveValue('Meal 1');
  await user.clear(screen.getByLabelText('Meal name'));
  view.unmount();
  await new Promise((r) => setTimeout(r, 30));
  expect((await getDay('2026-11-16')).meals[0]!.meal.name).toBe('Meal 1');
});
