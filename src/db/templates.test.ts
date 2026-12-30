import { beforeEach, expect, test, vi } from 'vitest';
import { db, resetDb } from './db';
import { getUsage, saveFood } from './foods';
import { createMeal, getDay, logFood, quickAdd } from './log';
import { applyTemplate, deleteTemplate, findTemplate, listTemplates, saveMealAsTemplate } from './templates';
import { getDayTargets } from './targets';
import { saveRoutine } from './workouts';

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-16T08:15:00Z'));
  await db.tableFoods.bulkPut([
    { id: 'usda:173904', name: 'Oats', source: 'usda', basis: '100g', nutrients: { kcal: 379 }, servings: [], searchKey: 'oats' },
    { id: 'usda:171265', name: 'Milk', source: 'usda', basis: '100g', nutrients: { kcal: 42 }, servings: [], searchKey: 'milk' },
  ]);
});

test('save a meal as a template and repeat it on another day', async () => {
  const m = await createMeal('2026-11-16');
  await logFood(m.id, 'usda:173904', 80, 'g');
  await quickAdd(m.id, 'Coffee', { kcal: 5 });
  const t = await saveMealAsTemplate(m.id, 'Usual breakfast');
  expect(t.items).toEqual([
    { kind: 'food', foodRef: 'usda:173904', amount: 80, unit: 'g' },
    { kind: 'quick', name: 'Coffee', nutrients: { kcal: 5 } },
  ]);
  vi.setSystemTime(new Date('2026-11-17T07:40:00Z'));
  const copy = await applyTemplate(t.id, '2026-11-17');
  expect(copy).toMatchObject({ name: 'Usual breakfast', date: '2026-11-17', time: '07:40' });
  const day = await getDay('2026-11-17');
  expect(day.totals.kcal).toBeCloseTo(308.2);
  expect(day.meals[0].entries.map((e) => e.nameSnapshot)).toEqual(['Oats', 'Coffee']);
});
test('deleted templates are not listed', async () => {
  const m = await createMeal('2026-11-16');
  const t = await saveMealAsTemplate(m.id, 'Empty');
  expect((await listTemplates()).map((x) => x.name)).toEqual(['Empty']);
  await deleteTemplate(t.id);
  expect(await listTemplates()).toEqual([]);
});
test('a template that cannot be fully repeated adds nothing', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Coffee', { kcal: 5 });
  await logFood(m.id, 'usda:173904', 80, 'g');
  const t = await saveMealAsTemplate(m.id, 'Breakfast');
  await db.tableFoods.delete('usda:173904'); // e.g. a table update dropped the food
  await expect(applyTemplate(t.id, '2026-11-17')).rejects.toThrow();
  expect((await getDay('2026-11-17')).meals).toEqual([]);
});
test('a day filled from a saved meal keeps its kind when the weekly plan changes later', async () => {
  const m = await createMeal('2026-11-16');
  await quickAdd(m.id, 'Coffee', { kcal: 5 });
  const t = await saveMealAsTemplate(m.id, 'Usual breakfast');
  const lower = await saveRoutine({ name: 'Lower', weekdays: [2], items: [] });
  await applyTemplate(t.id, '2026-11-17');
  await saveRoutine({ name: 'Lower', weekdays: [4], items: [] }, lower.id);
  expect((await getDayTargets('2026-11-17')).kind).toBe('training');
});

/** A saved meal with 2 slices of a bread whose slice weighs 30 g (150 kcal). */
async function toast() {
  const bread = await saveFood({ name: 'Bread', basis: '100g', nutrients: { kcal: 250, protein: 8 }, servings: [{ label: '1 slice', grams: 30 }] });
  const m = await createMeal('2026-11-16');
  await logFood(m.id, bread.id, 2, '1 slice');
  return { bread, saved: await saveMealAsTemplate(m.id, 'Toast') };
}
const repeated = async (id: string) => {
  await applyTemplate(id, '2026-11-17');
  const { amount, unit, nutrientsSnapshot } = (await getDay('2026-11-17')).meals.at(-1)!.entries[0]!;
  return { amount, unit, kcal: nutrientsSnapshot.kcal };
};
test('a saved meal follows a serving that is renamed, and so does the remembered amount', async () => {
  const { bread, saved } = await toast();
  await saveFood({ ...bread, servings: [{ label: '1 fatia', grams: 30 }] });
  expect(await repeated(saved.id)).toEqual({ amount: 2, unit: '1 fatia', kcal: 150 });
  expect(await getUsage(bread.id)).toMatchObject({ lastAmount: 2, lastUnit: '1 fatia' });
});
test('a saved meal keeps its weight when the serving is removed or replaced by a different one', async () => {
  const { bread, saved } = await toast();
  await saveFood({ ...bread, servings: [{ label: '1 thick slice', grams: 45 }] });
  expect(await repeated(saved.id)).toEqual({ amount: 60, unit: 'g', kcal: 150 });
  await saveFood({ ...bread, basis: '100ml', servings: [] });
  expect(await repeated(saved.id)).toEqual({ amount: 60, unit: 'ml', kcal: 150 });
});
test('a serving that keeps its name but not its weight is used at its new weight', async () => {
  const { bread, saved } = await toast();
  await saveFood({ ...bread, servings: [{ label: '1 slice', grams: 40 }] });
  expect(await repeated(saved.id)).toEqual({ amount: 2, unit: '1 slice', kcal: 200 });
});
test('a saved meal broken by an earlier rename says which food and serving', async () => {
  const { bread, saved } = await toast();
  await db.foods.put({ ...bread, servings: [{ label: '1 fatia', grams: 30 }] }); // renamed before saved meals followed
  await expect(applyTemplate(saved.id, '2026-11-17')).rejects.toThrow('Bread no longer has the serving “1 slice”');
  expect((await getDay('2026-11-17')).meals).toEqual([]);
});
test('a saved meal is found by name whatever the case, and can be replaced', async () => {
  const { saved } = await toast();
  expect((await findTemplate(' toast '))?.id).toBe(saved.id);
  expect(await findTemplate('Lunch')).toBeUndefined();
  const m = await createMeal('2026-11-18');
  await quickAdd(m.id, 'Coffee', { kcal: 5 });
  const replaced = await saveMealAsTemplate(m.id, 'Toast', saved.id);
  expect(await listTemplates()).toEqual([replaced]);
  expect(replaced).toMatchObject({ id: saved.id, createdAt: saved.createdAt, name: 'Toast', items: [{ kind: 'quick', name: 'Coffee', nutrients: { kcal: 5 } }] });
});
test('a meal logged before a serving was renamed can still be saved and repeated, at the weight it was', async () => {
  const { bread, saved } = await toast();
  const older = (await getDay('2026-11-16')).meals[0]!.meal.id;
  await saveFood({ ...bread, servings: [{ label: '1 fatia', grams: 30 }] });
  await saveMealAsTemplate(older, 'Toast', saved.id); // replaces one that works: it must go on working
  expect(await repeated(saved.id)).toEqual({ amount: 60, unit: 'g', kcal: 150 });
});
test("if the food's numbers changed as well, or it is gone, the saved meal keeps the numbers that were logged", async () => {
  const { bread } = await toast();
  const older = (await getDay('2026-11-16')).meals[0]!.meal.id;
  await logFood(older, 'usda:173904', 80, 'g');
  await saveFood({ ...bread, nutrients: { kcal: 270, protein: 8 }, servings: [] });
  await db.tableFoods.delete('usda:173904');
  const t = await saveMealAsTemplate(older, 'Toast 2');
  await applyTemplate(t.id, '2026-11-18');
  expect((await getDay('2026-11-18')).meals[0]!.entries.map((e) => [e.nameSnapshot, e.nutrientsSnapshot.kcal])).toEqual([['Bread', 150], ['Oats', expect.closeTo(303.2)]]);
});
test("a meal is added with its day's kind or not at all, so trying again never adds it twice", async () => {
  const { saved } = await toast();
  for (const add of [() => applyTemplate(saved.id, '2026-11-20'), () => createMeal('2026-11-20')]) {
    vi.spyOn(db.days, 'put').mockRejectedValueOnce(new Error('connection lost'));
    await expect(add()).rejects.toThrow('connection lost');
    expect((await getDay('2026-11-20')).meals).toEqual([]);
  }
});
