import { NUTRIENT_KEYS } from '../domain/nutrients';
import { matchesKey, normalize, queryWords, searchRank } from '../domain/search';
import { db, tablesGeneration } from './db';
import { isLive } from './records';
import type { Food, FoodUsage, Recipe, TableFood } from './types';

/**
 * group 0: foods and recipes used before or marked favourite; 1: saved foods and recipes;
 * 2: bundled table foods. `detail` is the brand, or 'USDA' / 'INSA' for table foods.
 */
export type SearchResult = {
  kind: 'food' | 'recipe';
  ref: string;
  name: string;
  detail?: string;
  group: 0 | 1 | 2;
};

let tableCache: { key: string; foods: Map<string, TableFood> } | null = null;

/**
 * The bundled tables, read from IndexedDB once and kept in memory until they are reloaded.
 * Reading the `tablesLoadedAt` marker on every call makes a live query depend on it, so a
 * search typed while the tables are still loading re-runs by itself when they arrive.
 */
async function tableFoods(): Promise<Map<string, TableFood>> {
  const loadedAt = (await db.meta.get('tablesLoadedAt'))?.value ?? '';
  const key = `${tablesGeneration()}|${loadedAt}`;
  if (!tableCache || tableCache.key !== key) {
    const foods = await db.tableFoods.toArray();
    tableCache = { key, foods: new Map(foods.map((f) => [f.id, f])) };
  }
  return tableCache.foods;
}

interface Sources {
  tables: Map<string, TableFood>;
  foods: Map<string, Food>;
  recipes: Map<string, Recipe>;
  usage: FoodUsage[];
}

async function loadSources(): Promise<Sources> {
  const [tables, foods, recipes, usage] = await Promise.all([
    tableFoods(),
    db.foods.toArray(),
    db.recipes.toArray(),
    db.foodUsage.toArray(),
  ]);
  return {
    tables,
    foods: new Map(foods.filter(isLive).map((f) => [f.id, f])),
    recipes: new Map(recipes.filter(isLive).map((r) => [r.id, r])),
    usage: usage.filter(isLive),
  };
}

const fromTable = (f: TableFood, group: 0 | 2): SearchResult => ({
  kind: 'food',
  ref: f.id,
  name: f.name,
  detail: f.source === 'usda' ? 'USDA' : 'INSA',
  group,
});
const fromFood = (f: Food, group: 0 | 1): SearchResult => ({ kind: 'food', ref: f.id, name: f.name, detail: f.brand, group });
const fromRecipe = (r: Recipe, group: 0 | 1): SearchResult => ({ kind: 'recipe', ref: r.id, name: r.name, group });

/** Turns a usage record into a result, or undefined when its food or recipe is gone. */
function resolveUsed(ref: string, s: Sources): SearchResult | undefined {
  const table = s.tables.get(ref);
  if (table) return fromTable(table, 0);
  const food = s.foods.get(ref);
  if (food) return fromFood(food, 0);
  const recipe = s.recipes.get(ref);
  if (recipe) return fromRecipe(recipe, 0);
  return undefined;
}

const wasLogged = (u: FoodUsage) => u.lastAmount > 0 && u.lastUsedAt !== '';
const newestFirst = (a: FoodUsage, b: FoodUsage) => b.lastUsedAt.localeCompare(a.lastUsedAt);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Table foods with exactly the same name can't be told apart on screen, so a search lists only one of them. */
const sameName = (f: TableFood) => `${f.source}|${f.name}`;
/** The one with the most values known; then the most servings. */
const moreComplete = (a: TableFood, b: TableFood) => {
  const known = (f: TableFood) => NUTRIENT_KEYS.filter((k) => f.nutrients[k] !== undefined).length;
  return known(a) - known(b) || a.servings.length - b.servings.length;
};

/**
 * Searches everything by name and brand, ignoring case, accents and small words, and matching word
 * starts and plurals. Order: used and favourite items (most recent first), then saved foods and
 * recipes (by name), then table foods (the food itself before dishes made with it).
 */
export async function searchAll(query: string, limit = 50): Promise<SearchResult[]> {
  if (normalize(query).length < 2) return [];
  const words = queryWords(query);
  const s = await loadSources();
  const hit = (...texts: (string | undefined)[]) => matchesKey(words, normalize(texts.filter(Boolean).join(' ')));

  const used: SearchResult[] = [];
  const usedRefs = new Set<string>();
  const usedNames = new Set<string>();
  for (const u of s.usage.filter((u) => u.favourite || wasLogged(u)).sort(newestFirst)) {
    const result = resolveUsed(u.foodRef, s);
    if (!result) continue;
    const table = s.tables.get(u.foodRef);
    if (!(table ? matchesKey(words, table.searchKey) : hit(result.name, result.detail))) continue;
    used.push(result);
    usedRefs.add(u.foodRef);
    if (table) usedNames.add(sameName(table));
  }

  const saved: SearchResult[] = [];
  for (const f of s.foods.values()) if (!usedRefs.has(f.id) && hit(f.name, f.brand)) saved.push(fromFood(f, 1));
  for (const r of s.recipes.values()) if (!usedRefs.has(r.id) && hit(r.name)) saved.push(fromRecipe(r, 1));
  saved.sort(byName);

  const tables: SearchResult[] = [];
  if (used.length + saved.length < limit) {
    const found = new Map<string, TableFood>();
    for (const f of s.tables.values()) {
      const name = sameName(f);
      if (usedNames.has(name) || !matchesKey(words, f.searchKey)) continue;
      const other = found.get(name);
      if (!other || moreComplete(f, other) > 0) found.set(name, f);
    }
    const ranked = [...found.values()].map((food) => ({ food, rank: searchRank(words, food.searchKey) }));
    ranked.sort((a, b) => a.rank - b.rank || a.food.name.length - b.food.name.length || byName(a.food, b.food));
    tables.push(...ranked.map(({ food }) => fromTable(food, 2)));
  }

  return [...used, ...saved, ...tables].slice(0, limit);
}

/** Foods and recipes logged before, most recent first. */
export async function recentItems(limit = 20): Promise<SearchResult[]> {
  const s = await loadSources();
  const out: SearchResult[] = [];
  for (const u of s.usage.filter(wasLogged).sort(newestFirst)) {
    const result = resolveUsed(u.foodRef, s);
    if (result) out.push(result);
    if (out.length >= limit) break;
  }
  return out;
}

export async function favouriteItems(): Promise<SearchResult[]> {
  const s = await loadSources();
  const out: SearchResult[] = [];
  for (const u of s.usage.filter((u) => u.favourite)) {
    const result = resolveUsed(u.foodRef, s);
    if (result) out.push(result);
  }
  return out.sort(byName);
}

export async function recipeItems(): Promise<SearchResult[]> {
  const recipes = (await db.recipes.toArray()).filter(isLive);
  return recipes.map((r) => fromRecipe(r, 1)).sort(byName);
}
