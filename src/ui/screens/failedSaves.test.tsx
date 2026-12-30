import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { Table } from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db, resetDb } from '../../db/db';
import { createMeal, getDay, logFood, quickAdd } from '../../db/log';
import { getUsage } from '../../db/foods';
import { saveExercise, startWorkout } from '../../db/workouts';
import { renderAt, user } from '../../test/render';

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-23T10:00:00Z'));
  await db.tableFoods.put({ id: 'usda:1', name: 'Oats', source: 'usda', basis: '100g', nutrients: { kcal: 379 }, servings: [], searchKey: 'oats' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** Makes the next write to a table fail, as a full disk or a closed database would. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const failOnce = (table: Table<any, string>, method: 'put' | 'add' = 'put') => vi.spyOn(table, method).mockRejectedValueOnce(new Error('disk full'));
const type = async (label: string | RegExp, value: string) => {
  const box = await screen.findByLabelText(label);
  await user.clear(box);
  await user.type(box, value);
};
const tap = async (name: string) => user.click(await screen.findByRole('button', { name }));

type Case = { what: string; fill: () => Promise<void>; fail: () => unknown; button: string; saved: () => Promise<boolean> };
const cases: Case[] = [
  {
    what: 'a food',
    fill: async () => { renderAt('#/foods/new'); await type('Name', 'Skyr'); await type('Calories (kcal)', '60'); },
    fail: () => failOnce(db.foods),
    button: 'Save',
    saved: async () => (await db.foods.count()) === 1,
  },
  {
    what: 'a recipe',
    fill: async () => {
      renderAt('#/recipes/new');
      await type('Recipe name', 'Papas');
      await type('Search ingredients', 'oat');
      await user.click(await screen.findByText('Oats'));
      await screen.findByLabelText('Grams of Oats');
    },
    fail: () => failOnce(db.recipes),
    button: 'Save',
    saved: async () => (await db.recipes.count()) === 1,
  },
  {
    what: 'a routine',
    fill: async () => { renderAt('#/routines/new'); await type('Name', 'Upper'); },
    fail: () => failOnce(db.routines),
    button: 'Save',
    saved: async () => (await db.routines.count()) === 1,
  },
  {
    what: 'an exercise',
    fill: async () => { renderAt('#/exercises/new'); await type('Name', 'Row'); await user.selectOptions(screen.getByLabelText('Muscle group'), 'Back'); },
    fail: () => failOnce(db.exercises),
    button: 'Save',
    saved: async () => (await db.exercises.count()) === 1,
  },
  {
    what: 'a weight',
    fill: async () => { renderAt('#/weight'); await type('Weight (kg)', '78'); },
    fail: () => failOnce(db.weights),
    button: 'Save weight',
    saved: async () => (await db.weights.count()) === 1,
  },
  {
    what: 'targets',
    fill: async () => { renderAt('#/settings'); await type('Calories (kcal), training day', '2300'); },
    fail: () => failOnce(db.targets),
    button: 'Save — applies from today',
    saved: async () => (await db.targets.count()) === 1,
  },
  {
    what: 'water settings',
    fill: async () => { renderAt('#/settings'); await type('Daily water target (ml)', '2500'); },
    fail: () => failOnce(db.settings),
    button: 'Save water settings',
    saved: async () => (await db.settings.get('settings'))?.waterTargetMl === 2500,
  },
  {
    what: 'a new meal',
    fill: async () => { renderAt('#/day/2026-11-23/log'); },
    fail: () => failOnce(db.meals, 'add'),
    button: 'New meal',
    saved: async () => (await db.meals.count()) === 1,
  },
  {
    what: 'a workout being started',
    fill: async () => { renderAt('#/workouts'); },
    fail: () => failOnce(db.workouts),
    button: 'Empty workout',
    saved: async () => (await db.workouts.count()) === 1,
  },
  {
    what: 'an exercise picked during a workout',
    fill: async () => {
      await saveExercise({ name: 'Bench', muscle: 'Chest', unit: 'kg', eachSide: false, note: '' });
      renderAt(`#/workout/${(await startWorkout({ date: '2026-11-23' })).id}/add`);
    },
    fail: () => failOnce(db.workouts),
    button: 'Bench',
    saved: async () => (await db.workouts.toArray())[0]!.entries.length === 1,
  },
  {
    what: 'a meal kept as a saved meal',
    fill: async () => {
      const m = await createMeal('2026-11-23');
      await quickAdd(m.id, 'Eggs', { kcal: 200 });
      renderAt(`#/meal/${m.id}`);
      await tap('Save as saved meal');
    },
    fail: () => failOnce(db.mealTemplates),
    button: 'Save',
    saved: async () => (await db.mealTemplates.count()) === 1,
  },
];

test.each(cases)('when saving $what fails, the screen says so and the button works again', async ({ fill, fail, button, saved }) => {
  await fill();
  await screen.findByRole('button', { name: button });
  fail();
  await tap(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save. Try again.');
  expect(await saved()).toBe(false);
  expect(screen.getByRole('button', { name: button })).toBeEnabled();
  await tap(button);
  await waitFor(async () => expect(await saved()).toBe(true));
});
test('two quick taps on Save make one routine', async () => {
  renderAt('#/routines/new');
  await type('Name', 'Upper');
  const save = screen.getByRole('button', { name: 'Save' });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(window.location.hash).toBe('#/workouts/routines'));
  expect(await db.routines.count()).toBe(1);
});
test('a food is logged together with its remembered amount, or not at all, so trying again never logs it twice', async () => {
  const m = await createMeal('2026-11-23');
  failOnce(db.foodUsage);
  await expect(logFood(m.id, 'usda:1', 80, 'g')).rejects.toThrow('disk full');
  expect((await getDay('2026-11-23')).meals[0]!.entries).toEqual([]);
  await logFood(m.id, 'usda:1', 80, 'g');
  expect((await getDay('2026-11-23')).meals[0]!.entries).toHaveLength(1);
  expect(await getUsage('usda:1')).toMatchObject({ lastAmount: 80 });
});
