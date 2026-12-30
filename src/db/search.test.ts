import { beforeEach, expect, test } from 'vitest';
import { db, resetDb } from './db';
import { deleteFood, recordUsage, saveFood, setFavourite } from './foods';
import { newRecord } from './records';
import type { TableFood } from './types';
import { normalize } from '../domain/search';
import { favouriteItems, recentItems, recipeItems, searchAll } from './search';

beforeEach(async () => {
  await resetDb();
  await db.tableFoods.bulkPut([
    { id: 'insa:1', name: 'Arroz agulha, cru', source: 'insa', basis: '100g', nutrients: {}, servings: [], searchKey: 'arroz agulha cru' },
    { id: 'insa:2', name: 'Arroz carolino, cozido', source: 'insa', basis: '100g', nutrients: {}, servings: [], searchKey: 'arroz carolino cozido' },
  ]);
});

test('used foods first, then saved foods, then tables', async () => {
  const mine = await saveFood({ name: 'Arroz do pai', basis: '100g', nutrients: {}, servings: [] });
  await recordUsage('insa:2', 150, 'g');
  expect((await searchAll('arroz')).map((r) => [r.ref, r.group])).toEqual([['insa:2', 0], [mine.id, 1], ['insa:1', 2]]);
});
test('short queries and deleted foods return nothing', async () => {
  const f = await saveFood({ name: 'Arroz velho', basis: '100g', nutrients: {}, servings: [] });
  await deleteFood(f.id);
  expect(await searchAll('a')).toEqual([]);
  expect(await searchAll('arroz velho')).toEqual([]);
});
test('recipes are searchable', async () => {
  await db.recipes.put(newRecord({ name: 'Arroz de pato', items: [], servings: 4 }));
  expect((await searchAll('pato'))[0]).toMatchObject({ kind: 'recipe', name: 'Arroz de pato', group: 1 });
});
test('results say where a food comes from', async () => {
  await saveFood({ name: 'Arroz integral', brand: 'Marca', basis: '100g', nutrients: {}, servings: [] });
  expect((await searchAll('arroz')).map((r) => r.detail)).toEqual(['Marca', 'INSA', 'INSA']);
});
test('recent, favourite and recipe lists', async () => {
  const mine = await saveFood({ name: 'Granola', basis: '100g', nutrients: {}, servings: [] });
  await recordUsage('insa:1', 80, 'g');
  await recordUsage(mine.id, 40, 'g');
  await setFavourite('insa:2', true); // a favourite that was never logged is not "recent"
  await db.recipes.put(newRecord({ name: 'Papas', items: [], servings: 2 }));
  expect((await recentItems()).map((r) => r.name)).toEqual(['Granola', 'Arroz agulha, cru']);
  expect((await favouriteItems()).map((r) => r.name)).toEqual(['Arroz carolino, cozido']);
  expect((await recipeItems()).map((r) => [r.kind, r.name])).toEqual([['recipe', 'Papas']]);
});
test('a food is found by its brand, before and after it has been logged', async () => {
  const skyr = await saveFood({ name: 'Skyr natural', brand: 'Hacendado', basis: '100g', nutrients: {}, servings: [] });
  const refs = async (query: string) => (await searchAll(query)).map((r) => r.ref);
  expect(await refs('hacendado')).toEqual([skyr.id]);
  expect(await refs('skyr hacendado')).toEqual([skyr.id]);
  await recordUsage(skyr.id, 150, 'g');
  expect(await refs('skyr hacendado')).toEqual([skyr.id]);
});
const table = (id: string, name: string, nutrients: TableFood['nutrients'] = {}): TableFood => ({
  id, name, source: id.startsWith('usda') ? 'usda' : 'insa', basis: '100g', nutrients, servings: [], searchKey: normalize(name),
});
test('table foods: the plain food first, dishes with it after, and shorter names first', async () => {
  await db.tableFoods.bulkPut(['Bolo de arroz', 'Arroz doce', 'Arroz de pato', 'Arroz cozido simples'].map((n, i) => table(`insa:${10 + i}`, n)));
  expect((await searchAll('arroz')).map((r) => r.name)).toEqual([
    'Arroz agulha, cru', 'Arroz cozido simples', 'Arroz carolino, cozido', 'Arroz doce', 'Arroz de pato', 'Bolo de arroz',
  ]);
});
test('table foods with the same name are listed once: the one used before, else the most complete', async () => {
  await db.tableFoods.bulkPut([
    table('usda:1', 'Raspberries, raw', { kcal: 57 }),
    table('usda:2', 'Raspberries, raw', { kcal: 52, fibre: 6.5 }),
    table('usda:3', 'Raspberries, raw', { kcal: 57 }),
  ]);
  expect((await searchAll('raspberries')).map((r) => r.ref)).toEqual(['usda:2']);
  await recordUsage('usda:3', 100, 'g');
  expect((await searchAll('raspberries')).map((r) => r.ref)).toEqual(['usda:3']);
});
test('names that differ only in a sign are different foods', async () => {
  await db.tableFoods.bulkPut([table('insa:714', 'Vinho tinto <12,5% vol.'), table('insa:715', 'Vinho tinto ≥12,5% vol.')]);
  expect((await searchAll('vinho')).map((r) => r.ref).sort()).toEqual(['insa:714', 'insa:715']);
  await recordUsage('insa:714', 150, 'ml');
  expect((await searchAll('vinho')).map((r) => r.ref)).toEqual(['insa:714', 'insa:715']);
});
