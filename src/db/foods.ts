import { normalizeBarcode } from '../domain/barcode';
import { nowIso } from '../domain/dates';
import { NUTRIENT_KEYS, type Nutrients, type Serving } from '../domain/nutrients';
import { db } from './db';
import { isLive, softDeleted, touched } from './records';
import type { BaseRecord, Food, FoodLike, FoodUsage, TableFood } from './types';

export function isTableRef(ref: string): boolean {
  return ref.startsWith('usda:') || ref.startsWith('insa:');
}

/** Resolves a table food or a saved food. Deleted foods are returned too, so old entries can show them. */
export async function getFood(ref: string): Promise<FoodLike | undefined> {
  return isTableRef(ref) ? db.tableFoods.get(ref) : db.foods.get(ref);
}

/** The saved food with this barcode (in any form it was read in); the most recently changed if several. */
export async function findFoodByBarcode(code: string): Promise<Food | undefined> {
  const normalized = normalizeBarcode(code);
  if (!normalized) return undefined;
  const matches = (await db.foods.where('barcode').equals(normalized).toArray()).filter(isLive);
  return matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

export async function listFoods(): Promise<Food[]> {
  const all = await db.foods.toArray();
  return all.filter(isLive).sort((a, b) => a.name.localeCompare(b.name));
}

/** Keeps only known nutrient keys with real numbers: a blank stays missing, never 0 or NaN. */
export function cleanNutrients(input: Nutrients): Nutrients {
  const out: Nutrients = {};
  for (const key of NUTRIENT_KEYS) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) out[key] = value;
  }
  return out;
}

function cleanServings(input: Serving[]): Serving[] {
  return input
    .map((s) => ({ label: s.label.trim(), grams: s.grams }))
    .filter((s) => s.label !== '' && Number.isFinite(s.grams) && s.grams > 0);
}

/** What one of a food's units turned into when the food was edited: `factor` of `unit`. */
type UnitChange = { unit: string; factor: number };

/**
 * Units that are gone after an edit. A serving with a new name and the same weight was renamed; any
 * other becomes its weight in g or ml, so what was saved with it stays the same amount of food.
 */
function changedUnits(before: Food, after: Food): Map<string, UnitChange> {
  const base = (f: Food) => (f.basis === '100g' ? 'g' : 'ml');
  const labels = (f: Food) => new Set(f.servings.map((s) => s.label));
  const [had, has] = [labels(before), labels(after)];
  const changes = new Map<string, UnitChange>();
  if (base(before) !== base(after)) changes.set(base(before), { unit: base(after), factor: 1 });
  for (const gone of before.servings.filter((s) => !has.has(s.label))) {
    const renamed = after.servings.find((s) => !had.has(s.label) && s.grams === gone.grams);
    changes.set(gone.label, renamed ? { unit: renamed.label, factor: 1 } : { unit: base(after), factor: gone.grams });
  }
  return changes;
}

/** Moves saved meals, and the amount remembered for the food, onto its new units. Days already logged don't change. */
async function followUnits(foodRef: string, changes: Map<string, UnitChange>): Promise<void> {
  if (changes.size === 0) return;
  const templates = (await db.mealTemplates.toArray()).filter((t) =>
    t.items.some((i) => i.kind === 'food' && i.foodRef === foodRef && changes.has(i.unit)),
  );
  await db.mealTemplates.bulkPut(
    templates.map((t) =>
      touched({
        ...t,
        items: t.items.map((i) => {
          const change = i.kind === 'food' && i.foodRef === foodRef ? changes.get(i.unit) : undefined;
          return change && i.kind === 'food' ? { ...i, amount: i.amount * change.factor, unit: change.unit } : i;
        }),
      }),
    ),
  );
  const usage = await db.foodUsage.get(foodRef);
  const change = usage && changes.get(usage.lastUnit);
  if (change) await db.foodUsage.put(touched({ ...usage, lastAmount: usage.lastAmount * change.factor, lastUnit: change.unit }));
}

export type FoodInput = Omit<Food, keyof BaseRecord | 'source'> & {
  id?: string;
  createdAt?: string;
  source?: Food['source'];
};

/** Creates a food, or updates the one with the given id (keeping its createdAt). */
export async function saveFood(input: FoodInput): Promise<Food> {
  const existing = input.id ? await db.foods.get(input.id) : undefined;
  const now = nowIso();
  const food: Food = {
    id: input.id ?? crypto.randomUUID(),
    createdAt: existing?.createdAt ?? input.createdAt ?? now,
    updatedAt: now,
    name: input.name.trim(),
    source: input.source ?? existing?.source ?? 'custom',
    basis: input.basis,
    nutrients: cleanNutrients(input.nutrients),
    servings: cleanServings(input.servings),
  };
  if (input.brand?.trim()) food.brand = input.brand.trim();
  if (input.barcode) food.barcode = input.barcode;
  if (input.sourceId) food.sourceId = input.sourceId;
  if (existing?.deletedAt) food.deletedAt = existing.deletedAt;
  await db.transaction('rw', db.foods, db.mealTemplates, db.foodUsage, async () => {
    await db.foods.put(food);
    if (existing) await followUnits(food.id, changedUnits(existing, food));
  });
  return food;
}

/** Copies any food (usually a read-only table food) into a new editable custom food. */
export async function duplicateFood(ref: string): Promise<Food> {
  const source = await getFood(ref);
  if (!source) throw new Error('Food not found');
  return saveFood({
    name: source.name,
    brand: 'brand' in source ? source.brand : undefined,
    basis: source.basis,
    nutrients: source.nutrients,
    servings: source.servings,
  });
}

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Until December 2026 the USDA table counted fibre as carbs, and so did foods made from it with
 * "Duplicate to edit". This takes the fibre out of the copies whose numbers were left as they were,
 * which is how they are recognized: every value is still the USDA food's of then, to two decimals.
 * A food with any number of its own doesn't match. One that equals a USDA food as it is now is
 * already right, so nothing is ever corrected twice. With `ids`, only those foods are looked at.
 */
export async function correctUsdaCopies(tableFoods: TableFood[], ids?: string[]): Promise<void> {
  const foods = ids ? (await db.foods.bulkGet(ids)).filter((f) => f !== undefined) : await db.foods.toArray();
  const copies = foods.filter((f) => isLive(f) && f.source === 'custom' && f.basis === '100g');
  if (copies.length === 0) return;
  const byKcal = new Map<number, Nutrients[]>(); // to look up quickly
  for (const { source, nutrients } of tableFoods) {
    if (source !== 'usda') continue;
    const kcal = cents(nutrients.kcal ?? 0);
    byKcal.set(kcal, [...(byKcal.get(kcal) ?? []), nutrients]);
  }
  const same = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? a === b : Math.abs(a - b) < 0.0101);
  const OTHERS = ['protein', 'fat', 'sugars', 'saturatedFat', 'salt'] as const;
  for (const copy of copies) {
    const n = copy.nutrients;
    const alike = (byKcal.get(cents(n.kcal ?? 0)) ?? []).filter((t) => OTHERS.every((key) => same(n[key], t[key])));
    if (alike.some((t) => same(n.carbs, t.carbs) && same(n.fibre, t.fibre))) continue;
    const original = alike.find(
      // Some USDA foods had no fibre value then, so their copies have none.
      (t) => t.carbs !== undefined && t.fibre && same(n.carbs, t.carbs + t.fibre) && (n.fibre === undefined || same(n.fibre, t.fibre)),
    );
    if (!original) continue;
    const nutrients = { ...n, carbs: cents(original.carbs!), fibre: cents(original.fibre!) };
    await db.foods.put(touched({ ...copy, nutrients }));
  }
}

export async function deleteFood(id: string): Promise<void> {
  const food = await db.foods.get(id);
  if (food && isLive(food)) await db.foods.put(softDeleted(food));
}

async function upsertUsage(foodRef: string, change: (current: FoodUsage) => void): Promise<void> {
  const existing = await db.foodUsage.get(foodRef);
  const now = nowIso();
  const usage: FoodUsage = {
    id: foodRef,
    foodRef,
    lastAmount: existing?.lastAmount ?? 0,
    lastUnit: existing?.lastUnit ?? '',
    lastUsedAt: existing?.lastUsedAt ?? '',
    favourite: existing?.favourite ?? false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  change(usage);
  await db.foodUsage.put(usage);
}

/** Remembers the last amount and unit used for a food or recipe. */
export async function recordUsage(foodRef: string, amount: number, unit: string): Promise<void> {
  await upsertUsage(foodRef, (u) => {
    u.lastAmount = amount;
    u.lastUnit = unit;
    u.lastUsedAt = u.updatedAt;
  });
}

export async function getUsage(foodRef: string): Promise<FoodUsage | undefined> {
  const usage = await db.foodUsage.get(foodRef);
  return usage && isLive(usage) ? usage : undefined;
}

export async function setFavourite(foodRef: string, on: boolean): Promise<void> {
  await upsertUsage(foodRef, (u) => {
    u.favourite = on;
  });
}
