// @vitest-environment node
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { TABLES_VERSION, type TableFile, type TableFoodRow } from '../../src/data/tableFormat';
import { carbsWithoutFibre, convertUsda, FIBRE_FROM } from './usda';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

test('convertUsda keeps generic foods and maps nutrients', () => {
  const t = convertUsda(fixture('usda'));
  expect(t.source).toBe('usda');
  expect(t.foods).toHaveLength(1);
  const [id, name, basis, values, servings] = t.foods[0];
  expect([id, name, basis]).toEqual(['usda:100', 'Oats', '100g']);
  expect(values[0]).toBe(379);
  expect(values[1]).toBe(13.2);
  expect(values[2]).toBeNull();
  expect(values[7]).toBeCloseTo(0.015);
  expect(servings).toEqual([['1 cup', 81]]);
});
test('Foundation Foods: energy and carbs fall back, measure units name the serving, foods with no energy are left out', () => {
  const t = convertUsda(fixture('usda-foundation'));
  expect(t.foods).toHaveLength(1);
  const [id, , , values, servings] = t.foods[0];
  expect(id).toBe('usda:300');
  expect(values[0]).toBe(120); // 2047 before 2048 when 1008 is missing
  expect(values[2]).toBe(20.123); // carbohydrate by summation, rounded to 3 decimals
  expect(values[4]).toBe(4.2); // 2033 (the newer fibre method) when 1079 is missing
  expect(values[5]).toBe(1.5); // 1063 when 2000 is missing
  expect(servings).toEqual([['2 tablespoon', 35.8]]);
});
test('convertUsda refuses to run when a nutrient id no longer means what the mapping assumes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'usda-'));
  cpSync(fixture('usda'), dir, { recursive: true });
  writeFileSync(join(dir, 'nutrient.csv'), '"id","name","unit_name","nutrient_nbr","rank"\n"1008","Protein","G","203","600.0"\n');
  expect(() => convertUsda(dir)).toThrow(/1008/);
});

const row = (id: string, carbs: number | null, fibre: number | null): TableFoodRow => [id, id, '100g', [50, 1, carbs, 0, fibre, null, null, null], []];
const carbsAndFibre = (rows: TableFoodRow[]) => rows.map((r) => [r[3][2], r[3][4]]);

test('carbs leave fibre out, as on EU labels; without a fibre value they stay as given, and never go below 0', () => {
  const rows = [row('usda:1', 11.94, 6.5), row('usda:2', 20, null), row('usda:3', null, 3), row('usda:4', -0.428, null), row('usda:5', 1, 1.4)];
  expect(carbsAndFibre(carbsWithoutFibre(rows))).toEqual([[5.44, 6.5], [20, null], [null, 3], [0, null], [0, 1.4]]);
});
test('a newer record with no usable fibre value takes it from the older record of the same food', () => {
  const [newer, older] = Object.entries(FIBRE_FROM)[0]!;
  expect(carbsAndFibre(carbsWithoutFibre([row(newer, 12.9, null), row(older, 11.9, 6.5)]))).toEqual([[6.4, 6.5], [5.4, 6.5]]);
  expect(carbsAndFibre(carbsWithoutFibre([row(newer, 17.8, 14.9), row(older, 18, 1.3)]))[0]).toEqual([16.5, 1.3]);
});
test('the table that ships with the app has fibre taken out of its carbs', () => {
  const read = (name: string) => JSON.parse(readFileSync(`public/food-tables/${name}.json`, 'utf8')) as TableFile;
  const foods = new Map(read('usda').foods.map((f) => [f[0], f]));
  expect(foods.get('usda:167755')?.slice(1, 4)).toEqual(['Raspberries, raw', '100g', [52, 1.2, 5.44, 0.65, 6.5, 4.42, 0.019, 0.003]]);
  expect(foods.get('usda:173904')?.[3][2]).toBe(57.6); // oats, 67.7 with fibre
  expect([...foods.values()].filter((f) => (f[3][2] ?? 0) < 0)).toEqual([]);
  for (const id of Object.keys(FIBRE_FROM)) expect(foods.get(id)?.[3][4], `${id} ${foods.get(id)?.[1]}`).toEqual(expect.any(Number));
  // The app reloads its copy when the version changes, so both files must carry the current one.
  expect([read('usda').version, read('insa').version]).toEqual([TABLES_VERSION, TABLES_VERSION]);
});
