import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'csv-parse/sync';
import { TABLES_VERSION, type TableFile, type TableFoodRow } from '../../src/data/tableFormat';
import { NUTRIENT_KEYS, type NutrientKey } from '../../src/domain/nutrients';

/** FoodData Central nutrient ids, in order of preference, for each of the app's nutrients. */
const SOURCES: Record<Exclude<NutrientKey, 'salt'>, number[]> = {
  kcal: [1008, 2047, 2048], // Energy; Atwater general; Atwater specific (Foundation Foods)
  protein: [1003],
  carbs: [1005, 1050], // by difference; by summation. Both count fibre: see carbsWithoutFibre
  fat: [1004],
  fibre: [1079, 2033], // the usual method; the newer one, the only value some Foundation Foods have
  sugars: [2000, 1063],
  saturatedFat: [1258],
};
const SODIUM_MG = 1093; // salt (g) = sodium (mg) × 2.5 / 1000

/** What each id must be in nutrient.csv for the mapping above to be right. */
const EXPECTED: Record<number, { name: RegExp; unit: string }> = {
  1008: { name: /^energy$/i, unit: 'KCAL' },
  2047: { name: /^energy \(atwater general/i, unit: 'KCAL' },
  2048: { name: /^energy \(atwater specific/i, unit: 'KCAL' },
  1003: { name: /^protein$/i, unit: 'G' },
  1005: { name: /^carbohydrate, by difference/i, unit: 'G' },
  1050: { name: /^carbohydrate, by summation/i, unit: 'G' },
  1004: { name: /^total lipid/i, unit: 'G' },
  1079: { name: /^fiber, total dietary/i, unit: 'G' },
  2033: { name: /^total dietary fiber/i, unit: 'G' },
  2000: { name: /sugars/i, unit: 'G' },
  1063: { name: /sugars/i, unit: 'G' },
  1258: { name: /^fatty acids, total saturated/i, unit: 'G' },
  1093: { name: /^sodium/i, unit: 'MG' },
};

const KEEP_TYPES = new Set(['foundation_food', 'sr_legacy_food']);

type Row = Record<string, string>;

function readCsv<T>(file: string, pick: (row: Row) => T | null): T[] {
  return parse(readFileSync(file, 'utf8'), {
    columns: true,
    skip_empty_lines: true,
    on_record: (row: Row) => pick(row),
  }) as T[];
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function verifyNutrientIds(dir: string): void {
  const file = join(dir, 'nutrient.csv');
  if (!existsSync(file)) return;
  for (const row of readCsv(file, (r) => r)) {
    const expected = EXPECTED[Number(row.id)];
    if (expected && (!expected.name.test(row.name) || row.unit_name.toUpperCase() !== expected.unit)) {
      throw new Error(`USDA nutrient ${row.id} is "${row.name}" [${row.unit_name}], not what the mapping expects`);
    }
  }
}

/**
 * Converts one unzipped FoodData Central CSV download (SR Legacy or Foundation Foods) to the
 * app's compact table. Keeps generic foods only; foods with no energy value are left out.
 */
export function convertUsda(dir: string): TableFile {
  verifyNutrientIds(dir);

  const names = new Map<string, string>();
  readCsv(join(dir, 'food.csv'), (r) => {
    if (KEEP_TYPES.has(r.data_type)) names.set(r.fdc_id, r.description.trim());
    return null;
  });

  const wanted = new Set<number>([...Object.values(SOURCES).flat(), SODIUM_MG]);
  const amounts = new Map<string, Map<number, number>>();
  readCsv(join(dir, 'food_nutrient.csv'), (r) => {
    const nutrientId = Number(r.nutrient_id);
    if (!names.has(r.fdc_id) || !wanted.has(nutrientId) || r.amount === '') return null;
    const amount = Number(r.amount);
    if (!Number.isFinite(amount)) return null;
    let perFood = amounts.get(r.fdc_id);
    if (!perFood) amounts.set(r.fdc_id, (perFood = new Map()));
    perFood.set(nutrientId, amount);
    return null;
  });

  const units = new Map<string, string>();
  const unitsFile = join(dir, 'measure_unit.csv');
  if (existsSync(unitsFile)) readCsv(unitsFile, (r) => (units.set(r.id, r.name.trim()), null));

  const servings = new Map<string, [string, number][]>();
  const portionsFile = join(dir, 'food_portion.csv');
  if (existsSync(portionsFile)) {
    readCsv(portionsFile, (r) => {
      const grams = Number(r.gram_weight);
      if (!names.has(r.fdc_id) || r.gram_weight === '' || !Number.isFinite(grams) || grams <= 0) return null;
      const unitName = units.get(r.measure_unit_id);
      const what = r.modifier.trim() || (unitName && unitName !== 'undetermined' ? unitName : '') || r.portion_description.trim();
      const amount = r.amount === '' ? '' : String(Number(r.amount));
      const label = `${amount} ${what}`.trim();
      if (!what || !label) return null;
      let list = servings.get(r.fdc_id);
      if (!list) servings.set(r.fdc_id, (list = []));
      if (!list.some(([existing]) => existing === label)) list.push([label, round3(grams)]);
      return null;
    });
  }

  const foods: TableFoodRow[] = [];
  for (const [fdcId, name] of names) {
    const perFood = amounts.get(fdcId) ?? new Map<number, number>();
    const values = NUTRIENT_KEYS.map((key) => {
      if (key === 'salt') {
        const sodium = perFood.get(SODIUM_MG);
        return sodium === undefined ? null : round3((sodium * 2.5) / 1000);
      }
      for (const id of SOURCES[key]) {
        const amount = perFood.get(id);
        if (amount !== undefined) return round3(amount);
      }
      return null;
    });
    if (values[0] === null) continue; // no energy value: no use in a food log
    foods.push([`usda:${fdcId}`, name, '100g', values, servings.get(fdcId) ?? []]);
  }
  return { version: TABLES_VERSION, source: 'usda', foods };
}

/**
 * Foundation Foods with no usable fibre value, and the SR Legacy record of the same food that has
 * one. Raw potatoes do have a value, but by a method that counts their raw starch as fibre (14 g).
 */
export const FIBRE_FROM: Record<string, string> = {
  // Fruit
  'usda:2710824': 'usda:171706', // avocado, Hass
  'usda:2263889': 'usda:171711', // blueberries
  'usda:2346411': 'usda:171711',
  'usda:2346399': 'usda:171719', // sweet cherries
  'usda:2263891': 'usda:174683', // green grapes
  'usda:2346413': 'usda:174683',
  'usda:2263890': 'usda:174683', // red grapes
  'usda:2346412': 'usda:174683',
  'usda:2710816': 'usda:169911', // honeydew melon
  'usda:2263888': 'usda:167755', // raspberries
  'usda:2346410': 'usda:167755',
  'usda:2263887': 'usda:167762', // strawberries
  'usda:2346409': 'usda:167762',
  'usda:2263892': 'usda:167772', // applesauce
  'usda:2346414': 'usda:167772',
  // Juice
  'usda:2003590': 'usda:167771', // apple
  'usda:2003594': 'usda:168117', // cranberry
  'usda:2003592': 'usda:173041', // grape, purple
  'usda:2003593': 'usda:173041', // grape, white
  'usda:2003595': 'usda:173038', // grapefruit
  'usda:2003591': 'usda:169100', // orange, from concentrate
  'usda:2003597': 'usda:169098', // orange, not from concentrate
  'usda:2003596': 'usda:170458', // tomato
  // Vegetables
  'usda:321611': 'usda:169143', // green beans, canned
  'usda:2346407': 'usda:169975', // green cabbage
  'usda:2346408': 'usda:169977', // red cabbage
  'usda:2346405': 'usda:169988', // celery
  'usda:2346406': 'usda:168409', // cucumber
  'usda:326196': 'usda:169240', // kale, frozen, cooked
  'usda:2346388': 'usda:169248', // iceberg lettuce
  'usda:2346391': 'usda:169249', // green leaf lettuce
  'usda:2346390': 'usda:168431', // red leaf lettuce
  'usda:2346389': 'usda:169247', // romaine lettuce
  'usda:1750345': 'usda:168580', // oyster mushrooms
  'usda:1750346': 'usda:169242', // shiitake mushrooms
  'usda:1750347': 'usda:169251', // white mushrooms
  'usda:2346401': 'usda:170027', // russet potatoes, raw
  'usda:2346402': 'usda:170029', // red potatoes, raw
  'usda:2346403': 'usda:170026', // gold potatoes, raw
  'usda:333281': 'usda:170051', // canned tomatoes
  'usda:747693': 'usda:168556', // ketchup
  // Beans, grains and seeds
  'usda:2644281': 'usda:175202', // cannellini beans, dry
  'usda:2644284': 'usda:173758', // black-eyed peas, dry
  'usda:2644282': 'usda:173756', // chickpeas, dry
  'usda:2644283': 'usda:172420', // lentils, dry
  'usda:1104766': 'usda:174273', // soy flour, full-fat
  'usda:2710819': 'usda:170554', // chia seeds
  'usda:790146': 'usda:168896', // bread flour
  'usda:1104913': 'usda:169723', // pastry flour
  'usda:789890': 'usda:168894', // plain flour, bleached
  'usda:789951': 'usda:168936', // plain flour, unbleached
  'usda:1104812': 'usda:168898', // brown rice flour
  'usda:1104867': 'usda:169714', // glutinous rice flour
  'usda:334536': 'usda:167668', // restaurant fried rice
};

const CARBS = NUTRIENT_KEYS.indexOf('carbs');
const FIBRE = NUTRIENT_KEYS.indexOf('fibre');

/**
 * Takes fibre out of USDA carbohydrate, which counts it ("by difference"). EU labels, INSA and Open
 * Food Facts don't, so this makes a gram of carbs mean the same for every food in the app. A food
 * whose fibre isn't known keeps its carbohydrate as given. A few meats come out slightly below 0
 * "by difference"; they have none.
 */
export function carbsWithoutFibre(foods: TableFoodRow[]): TableFoodRow[] {
  const fibreOf = new Map(foods.map(([id, , , values]) => [id, values[FIBRE] ?? null]));
  return foods.map(([id, name, basis, given, servings]) => {
    const values = [...given];
    const source = FIBRE_FROM[id];
    values[FIBRE] = (source === undefined ? undefined : fibreOf.get(source)) ?? given[FIBRE] ?? null;
    const carbs = given[CARBS] ?? null;
    if (carbs !== null) values[CARBS] = round3(Math.max(0, carbs - (values[FIBRE] ?? 0)));
    return [id, name, basis, values, servings];
  });
}
