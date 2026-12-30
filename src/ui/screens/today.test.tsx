import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { db, resetDb } from '../../db/db';
import { createMeal, getDay, quickAdd } from '../../db/log';
import { getDayTargets, setTargets } from '../../db/targets';
import { renderAt, user } from '../../test/render';

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-16T10:00:00Z'));
});

test('first launch: empty day, totals only, no bars', async () => {
  renderAt('#/day/2026-11-16');
  expect(await screen.findByText('Mon 16 Nov')).toBeInTheDocument();
  expect(await screen.findByText('0 kcal')).toBeInTheDocument(); // shown once the day and its targets are read
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByRole('button', { name: 'Log food' })).toBeInTheDocument();
});
test('with a calorie target only, one bar and "x / y kcal"', async () => {
  await setTargets('2026-11-01', { kcal: 2300 });
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, undefined, { kcal: 1640 });
  renderAt('#/day/2026-11-16');
  expect(await screen.findByText('1640 / 2300 kcal')).toBeInTheDocument();
  expect(screen.getAllByRole('progressbar')).toHaveLength(1);
});
test('the day lists its meals and what was eaten', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Lunch out', { kcal: 700, protein: 35 });
  renderAt('#/day/2026-11-16');
  expect(await screen.findByText('Meal 1 · 10:00')).toBeInTheDocument();
  expect(screen.getByText('Lunch out')).toBeInTheDocument();
  expect(screen.getByText('35 g')).toBeInTheDocument(); // protein total, no target
});
test('Log food → New meal creates "Meal 1" and opens food search', async () => {
  renderAt('#/day/2026-11-16');
  await user.click(await screen.findByRole('button', { name: 'Log food' }));
  await user.click(screen.getByRole('button', { name: 'New meal' }));
  expect(await screen.findByPlaceholderText('Search foods')).toBeInTheDocument();
  expect((await getDay('2026-11-16')).meals[0].meal.name).toBe('Meal 1');
});
test('Log food offers the day\'s meals, and picking one opens it for adding', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, undefined, { kcal: 300 }); // an empty meal would be removed when the day is shown
  renderAt('#/day/2026-11-16');
  await user.click(await screen.findByRole('button', { name: 'Log food' }));
  await user.click(await screen.findByRole('button', { name: 'Meal 1 · 10:00' }));
  expect(await screen.findByPlaceholderText('Search foods')).toBeInTheDocument();
  expect(window.location.hash).toBe(`#/meal/${m.id}/add`);
});
test('arrows change the day and Day complete persists', async () => {
  renderAt('#/day/2026-11-16');
  await user.click(await screen.findByRole('button', { name: 'Previous day' }));
  expect(await screen.findByText('Sun 15 Nov')).toBeInTheDocument();
  await user.click(screen.getByRole('checkbox', { name: 'Day complete' }));
  await waitFor(async () => expect((await getDay('2026-11-15')).complete).toBe(true));
});
test('the food log no longer shows the backup banner (it moved to Home)', async () => {
  vi.setSystemTime(new Date('2026-10-01T10:00:00Z'));
  await quickAdd((await createMeal('2026-10-01')).id, undefined, { kcal: 1 });
  vi.setSystemTime(new Date('2026-11-16T10:00:00Z'));
  renderAt('#/day/2026-11-16');
  await screen.findByText('Mon 16 Nov');
  expect(screen.queryByText(/Last backup/)).toBeNull();
});
test('the food log links back to Home', async () => {
  renderAt('#/day/2026-11-16');
  await user.click(await screen.findByRole('link', { name: 'Home' }));
  expect(await screen.findByRole('link', { name: 'Food log' })).toBeInTheDocument();
});
test('an address that is not a date goes to today', async () => {
  renderAt('#/day/not-a-date');
  expect(await screen.findByText('Mon 16 Nov')).toBeInTheDocument();
});
test('reopening the app the next morning shows the new day, not yesterday', async () => {
  vi.setSystemTime(new Date('2026-11-16T22:00:00Z'));
  renderAt('#/day/2026-11-16');
  expect(await screen.findByText('Mon 16 Nov')).toBeInTheDocument();
  vi.setSystemTime(new Date('2026-11-17T08:00:00Z'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await screen.findByText('Tue 17 Nov')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Food log' })).toBeInTheDocument(); // on Home
});
test('reopening while looking at an earlier day stays on that day', async () => {
  renderAt('#/day/2026-11-10');
  expect(await screen.findByText('Tue 10 Nov')).toBeInTheDocument();
  vi.setSystemTime(new Date('2026-11-17T08:00:00Z'));
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByText('Tue 10 Nov')).toBeInTheDocument();
});
test('a screen that crashes shows a way out instead of a blank page', async () => {
  const m = await createMeal('2026-11-16');
  await db.logEntries.put({ id: 'broken', createdAt: 'x', updatedAt: 'x', mealId: m.id } as never); // as a bad record would
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  renderAt('#/day/2026-11-16');
  expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open Settings' })).toHaveAttribute('href', '#/settings');
  quiet.mockRestore();
});
test('at 00:30 the app opens on the new date and a meal logged then belongs to it', async () => {
  vi.setSystemTime(new Date('2026-07-01T23:30:00Z')); // 00:30 on 2 July in Lisbon (summer time)
  renderAt('#/');
  expect(await screen.findByText('Thu 2 Jul')).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: '+ Log food' }));
  await user.click(await screen.findByRole('button', { name: 'New meal' }));
  await screen.findByPlaceholderText('Search foods');
  const day = await getDay('2026-07-02');
  expect(day.meals.map((x) => [x.meal.date, x.meal.time])).toEqual([['2026-07-02', '00:30']]);
});
test('a past day can be switched from the food log', async () => {
  await setTargets('2026-11-01', { kcal: 2400 }, { kcal: 2000 });
  renderAt('#/day/2026-11-15');
  expect(await screen.findByText('0 / 2000 kcal')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Rest day' })).toHaveAttribute('aria-checked', 'true');
  await user.click(screen.getByRole('radio', { name: 'Training day' }));
  expect(await screen.findByText('0 / 2400 kcal')).toBeInTheDocument();
  expect((await getDayTargets('2026-11-15')).kind).toBe('training');
  expect((await getDayTargets('2026-11-16')).kind).toBe('rest');
});
test('a bar turns amber only when a limit is passed: not for protein, nor by less than what shows', async () => {
  await setTargets('2026-11-01', { kcal: 2000, protein: 150, carbs: 200, fat: 65 });
  await quickAdd((await createMeal('2026-11-16')).id, undefined, { kcal: 2100, protein: 163, carbs: 200.4, fat: 70 });
  renderAt('#/day/2026-11-16');
  await screen.findByText('2100 / 2000 kcal');
  const amber = screen.getAllByRole('progressbar').filter((bar) => bar.firstElementChild!.classList.contains('bg-warn'));
  expect(amber.map((bar) => bar.getAttribute('aria-label'))).toEqual(['Calories', 'Fat']);
});
const nextMorning = async () => {
  vi.setSystemTime(new Date('2026-11-17T08:00:00Z'));
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await new Promise((r) => setTimeout(r, 50));
};
/** Puts the phone away at one time and picks it up at another. */
const away = async (from: string, to: string) => {
  const set = (visible: boolean) => Object.defineProperty(document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true });
  vi.setSystemTime(new Date(from));
  set(false);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  vi.setSystemTime(new Date(to));
  set(true);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  Reflect.deleteProperty(document, 'visibilityState');
  await new Promise((r) => setTimeout(r, 50));
};
test("dinner left open just after midnight isn't where breakfast goes", async () => {
  vi.setSystemTime(new Date('2026-11-16T23:50:00Z'));
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Dinner', { kcal: 700 });
  renderAt(`#/meal/${m.id}`);
  await screen.findByRole('heading', { name: 'Meal 1' });
  await away('2026-11-17T00:05:00Z', '2026-11-17T08:00:00Z');
  expect(await screen.findByRole('heading', { name: 'Tue 17 Nov' })).toBeInTheDocument(); // Home
});
test('looking away for a minute at midnight while logging dinner does not interrupt it', async () => {
  vi.setSystemTime(new Date('2026-11-16T23:50:00Z'));
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Dinner', { kcal: 700 });
  renderAt(`#/meal/${m.id}`);
  await screen.findByRole('heading', { name: 'Meal 1' });
  await away('2026-11-16T23:59:00Z', '2026-11-17T00:01:00Z');
  expect(screen.getByRole('heading', { name: 'Meal 1' })).toBeInTheDocument();
});
test("recipes left open overnight no longer lead back to yesterday's meal", async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Dinner', { kcal: 700 });
  renderAt(`#/meal/${m.id}/add?tab=recipes`);
  await user.click(await screen.findByRole('link', { name: 'Manage recipes' }));
  await screen.findByRole('heading', { name: 'Recipes' });
  await nextMorning();
  await user.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'Tue 17 Nov' })).toBeInTheDocument(); // Home
});
test("a food half typed overnight is kept, but isn't logged on yesterday's meal", async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Dinner', { kcal: 700 });
  renderAt(`#/foods/new?meal=${m.id}`);
  await user.type(await screen.findByLabelText('Name'), 'Skyr');
  await nextMorning();
  expect(screen.getByLabelText('Name')).toHaveValue('Skyr');
  await user.type(screen.getByLabelText('Calories (kcal)'), '60');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('heading', { name: 'Tue 17 Nov' })).toBeInTheDocument();
  expect((await db.foods.toArray()).map((f) => f.name)).toEqual(['Skyr']);
});
test("the same screens keep an earlier day's meal, which was opened on purpose", async () => {
  const m = await createMeal('2026-11-10');
  await quickAdd(m.id, 'Dinner', { kcal: 700 });
  renderAt(`#/recipes?from=${encodeURIComponent(`/meal/${m.id}/add?tab=recipes`)}`);
  await screen.findByRole('heading', { name: 'Recipes' });
  await nextMorning();
  await user.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'Add food' })).toBeInTheDocument();
});
