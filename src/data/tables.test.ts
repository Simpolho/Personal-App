import { beforeEach, expect, test } from 'vitest';
import { exportAll, importAll } from '../db/backup';
import { db, resetDb } from '../db/db';
import { saveFood } from '../db/foods';
import { searchAll } from '../db/search';
import type { Nutrients } from '../domain/nutrients';
import { ensureTablesLoaded, parseTableFile, TABLES_VERSION, type TableFile } from './tables';

beforeEach(() => resetDb());

const file: TableFile = { version: TABLES_VERSION, source: 'insa', foods: [['insa:IS001', 'Açúcar branco', '100g', [400, 0, 100, 0, 0, 100, 0, 0], []]] };
const fakeFetch = (async (url: string) =>
  url.endsWith('insa.json') ? new Response(JSON.stringify(file)) : new Response('', { status: 404 })) as typeof fetch;

test('loads once per version', async () => {
  expect(await ensureTablesLoaded(fakeFetch)).toBe('loaded');
  expect(await ensureTablesLoaded(fakeFetch)).toBe('already');
  expect(await db.tableFoods.get('insa:IS001')).toMatchObject({ searchKey: 'acucar branco', nutrients: { kcal: 400, protein: 0 } });
});
test('parseTableFile drops nulls instead of storing zeros', () =>
  expect(parseTableFile({ ...file, foods: [['usda:1', 'X', '100g', [10, null, null, null, null, null, null, null], []]] })[0].nutrients).toEqual({ kcal: 10 }));
test('parseTableFile restores servings', () =>
  expect(parseTableFile({ ...file, foods: [['usda:1', 'X', '100g', [10, null, null, null, null, null, null, null], [['1 cup', 81]]]] })[0].servings).toEqual([{ label: '1 cup', grams: 81 }]));
test('a search made before the tables arrive does not hide them afterwards', async () => {
  expect(await searchAll('acucar')).toEqual([]);
  await ensureTablesLoaded(fakeFetch);
  expect((await searchAll('acucar')).map((r) => r.ref)).toEqual(['insa:IS001']);
});
test('when no table file can be fetched, nothing is marked as loaded so the next launch tries again', async () => {
  const offline = (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
  await ensureTablesLoaded(offline);
  expect(await db.meta.get('tablesVersion')).toBeUndefined();
  expect(await ensureTablesLoaded(fakeFetch)).toBe('loaded');
});
test('if one table file fails to download, what arrived is usable and the rest is fetched next launch', async () => {
  const usda: TableFile = { version: TABLES_VERSION, source: 'usda', foods: [['usda:1', 'Oats', '100g', [379, null, null, null, null, null, null, null], []]] };
  const flaky = (async (url: string) => {
    if (url.endsWith('usda.json')) throw new TypeError('network');
    return new Response(JSON.stringify(file));
  }) as typeof fetch;
  await ensureTablesLoaded(flaky);
  expect(await db.tableFoods.count()).toBe(1);
  expect(await db.meta.get('tablesVersion')).toBeUndefined();
  const working = (async (url: string) => new Response(JSON.stringify(url.endsWith('usda.json') ? usda : file))) as typeof fetch;
  expect(await ensureTablesLoaded(working)).toBe('loaded');
  expect(await db.tableFoods.count()).toBe(2);
  expect(await ensureTablesLoaded(working)).toBe('already');
});
test('an old copy of a table file (cached by the browser from before an update) is not taken for the new one', async () => {
  const stale = (async () => new Response(JSON.stringify({ ...file, version: '2026-01' }))) as typeof fetch;
  await ensureTablesLoaded(stale);
  expect(await db.meta.get('tablesVersion')).toBeUndefined();
  expect(await db.tableFoods.count()).toBe(0);
  expect(await ensureTablesLoaded(fakeFetch)).toBe('loaded');
  expect(await ensureTablesLoaded(fakeFetch)).toBe('already');
});
test('an update that only half arrives keeps the tables that were there, and is tried again', async () => {
  await db.tableFoods.bulkPut(parseTableFile({ ...file, foods: [['insa:1', 'Antigo', '100g', [1, null, null, null, null, null, null, null], []]] }));
  await db.meta.put({ key: 'tablesVersion', value: '2026-01' });
  const flaky = (async (url: string) => {
    if (url.endsWith('usda.json')) throw new TypeError('network');
    return new Response(JSON.stringify(file));
  }) as typeof fetch;
  await ensureTablesLoaded(flaky);
  expect((await db.tableFoods.toArray()).map((f) => f.name)).toEqual(['Antigo']);
  await ensureTablesLoaded(fakeFetch);
  expect((await db.tableFoods.toArray()).map((f) => f.name)).toEqual(['Açúcar branco']);
});

const berries: TableFile = {
  version: TABLES_VERSION,
  source: 'usda',
  foods: [
    ['usda:167755', 'Raspberries, raw', '100g', [52, 1.2, 5.44, 0.65, 6.5, 4.42, 0.019, 0.003], []],
    ['usda:2346411', 'Blueberries, raw', '100g', [63.9, 0.703, 12.172, 0.306, 2.4, 9.356, null, 0], []],
  ],
};
const newTables = (async (url: string) => (url.endsWith('usda.json') ? new Response(JSON.stringify(berries)) : new Response('', { status: 404 }))) as typeof fetch;
/** What "Duplicate to edit" made of the old table's foods: fibre in the carbs, two decimals. */
const oldCopy = (name: string, change: Nutrients = {}) =>
  saveFood({ name, basis: '100g', nutrients: { kcal: 52, protein: 1.2, carbs: 11.94, fat: 0.65, fibre: 6.5, sugars: 4.42, saturatedFat: 0.02, salt: 0, ...change }, servings: [] });

test('copies made of USDA foods get the corrected carbs too, whatever they were renamed to', async () => {
  const copy = await oldCopy('Framboesas');
  const noFibre = await saveFood({ name: 'Mirtilos', basis: '100g', nutrients: { kcal: 63.9, protein: 0.7, carbs: 14.57, fat: 0.31, sugars: 9.36, salt: 0 }, servings: [] });
  await ensureTablesLoaded(newTables);
  expect((await db.foods.get(copy.id))!.nutrients).toEqual({ ...copy.nutrients, carbs: 5.44 });
  expect((await db.foods.get(noFibre.id))!.nutrients).toEqual({ ...noFibre.nutrients, carbs: 12.17, fibre: 2.4 });
});
test('foods with any number of their own are left alone, and a corrected copy is never corrected twice', async () => {
  const edited = await oldCopy('Framboesas', { kcal: 55 });
  const label = await oldCopy('Framboesas do Continente', { carbs: 5.4 });
  const scanned = await saveFood({ name: 'Polpa', source: 'off', basis: '100g', nutrients: edited.nutrients, servings: [] });
  const copy = await oldCopy('Raspberries, raw');
  await ensureTablesLoaded(newTables);
  await db.meta.delete('tablesVersion');
  await ensureTablesLoaded(newTables);
  const carbs = async (id: string) => (await db.foods.get(id))!.nutrients.carbs;
  expect([await carbs(edited.id), await carbs(label.id), await carbs(scanned.id), await carbs(copy.id)]).toEqual([11.94, 5.4, 11.94, 5.44]);
});
test('a copy restored from an older backup is corrected as well', async () => {
  await oldCopy('Framboesas');
  const backup = JSON.parse(JSON.stringify(await exportAll()));
  await resetDb();
  await ensureTablesLoaded(newTables);
  await importAll(backup);
  expect((await db.foods.toArray()).map((f) => f.nutrients.carbs)).toEqual([5.44]);
});
test('a copy that matches a USDA food as it is now is left alone, even if it also matches how another one was', async () => {
  const like = (id: string, name: string, carbs: number): TableFile['foods'][number] => [id, name, '100g', [88, 2.35, carbs, 1.18, 0.6, 12.35, 0, 0.038], []];
  const yogurts: TableFile = { version: TABLES_VERSION, source: 'usda', foods: [like('usda:1', 'Yogurt, lime', 17.05), like('usda:2', 'Yogurt, peach', 16.45)] };
  const lime = await saveFood({ name: 'Iogurte', basis: '100g', nutrients: { kcal: 88, protein: 2.35, carbs: 17.05, fat: 1.18, fibre: 0.6, sugars: 12.35, saturatedFat: 0, salt: 0.04 }, servings: [] });
  await ensureTablesLoaded((async (url: string) => (url.endsWith('usda.json') ? new Response(JSON.stringify(yogurts)) : new Response('', { status: 404 }))) as typeof fetch);
  expect(await db.foods.get(lime.id)).toEqual(lime);
});
test('an import does not touch the foods it did not bring', async () => {
  await ensureTablesLoaded(newTables);
  const backup = JSON.parse(JSON.stringify(await exportAll()));
  const mine = await oldCopy('Framboesas'); // typed in after the correction, so these numbers are meant
  await importAll(backup);
  expect(await db.foods.get(mine.id)).toEqual(mine);
});
