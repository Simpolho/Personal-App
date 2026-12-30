import { localTime } from '../domain/dates';
import { NUTRIENT_KEYS } from '../domain/nutrients';
import { db } from './db';
import { getFood } from './foods';
import { getMealView, keepDayKind, logFood, quickAdd } from './log';
import { isLive, newRecord, softDeleted, touched } from './records';
import { logRecipe } from './recipes';
import type { FoodLike, LogEntry, Meal, MealTemplate, TemplateItem } from './types';

/** A saved meal that can't be repeated; the message says which food is the problem. */
export class SavedMealError extends Error {}

const baseUnit = (food: FoodLike) => (food.basis === '100g' ? 'g' : 'ml');
const hasUnit = (food: FoodLike, unit: string) => unit === baseUnit(food) || food.servings.some((s) => s.label === unit);

/**
 * The amount of a logged food in g or ml, worked out from its numbers. Null unless at least two of
 * them agree, because the food's own numbers can have been edited since.
 */
function loggedWeight(entry: LogEntry, food: FoodLike): number | null {
  const weights = NUTRIENT_KEYS.flatMap((key) => {
    const [logged, per100] = [entry.nutrientsSnapshot[key], food.nutrients[key]];
    return logged !== undefined && per100 !== undefined && per100 > 0 ? [(logged / per100) * 100] : [];
  });
  if (weights.length < 2) return null;
  const [low, high] = [Math.min(...weights), Math.max(...weights)];
  return high > 0 && high - low <= high * 0.001 ? Math.round(high * 100) / 100 : null;
}

/**
 * What a saved meal keeps of an entry: the food and amount, to be logged with its values of the day.
 * An older entry can have a serving the food no longer has; it is kept by weight, or, if that can't
 * be known, as the plain numbers that were logged. So a meal can always be repeated once saved.
 */
async function toItem(e: LogEntry): Promise<TemplateItem> {
  if (e.recipeRef) return { kind: 'recipe', recipeRef: e.recipeRef, amount: e.amount };
  const food = e.foodRef ? await getFood(e.foodRef) : undefined;
  if (food && hasUnit(food, e.unit)) return { kind: 'food', foodRef: food.id, amount: e.amount, unit: e.unit };
  const weight = food ? loggedWeight(e, food) : null;
  if (food && weight !== null) return { kind: 'food', foodRef: food.id, amount: weight, unit: baseUnit(food) };
  return { kind: 'quick', name: e.nameSnapshot, nutrients: e.nutrientsSnapshot };
}

/** The saved meal with this name, ignoring case; the most recently changed if there are several. */
export async function findTemplate(name: string): Promise<MealTemplate | undefined> {
  const fold = (s: string) => s.trim().toLowerCase();
  const same = (await listTemplates()).filter((t) => fold(t.name) === fold(name));
  return same.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** Saves a meal's current foods under a name so it can be repeated on another day, replacing `replaceId` if given. */
export async function saveMealAsTemplate(mealId: string, name: string, replaceId?: string): Promise<MealTemplate> {
  const view = await getMealView(mealId);
  if (!view) throw new Error('Meal not found');
  const items = await Promise.all(view.entries.map(toItem));
  const fields = { name: name.trim() || view.meal.name, items };
  const replaced = replaceId ? await db.mealTemplates.get(replaceId) : undefined;
  const template: MealTemplate = replaced ? touched({ ...replaced, ...fields }) : newRecord(fields);
  await db.mealTemplates.put(template);
  return template;
}

export async function listTemplates(): Promise<MealTemplate[]> {
  return (await db.mealTemplates.toArray()).filter(isLive).sort((a, b) => a.name.localeCompare(b.name));
}

export async function deleteTemplate(id: string): Promise<void> {
  const template = await db.mealTemplates.get(id);
  if (template && isLive(template)) await db.mealTemplates.put(softDeleted(template));
}

/**
 * Creates a meal on `date` from a saved meal. Its foods are logged fresh, with today's values.
 * All or nothing: if one item can no longer be logged, no meal is created and this throws a
 * SavedMealError.
 */
export async function applyTemplate(templateId: string, date: string, now: Date = new Date()): Promise<Meal> {
  const template = await db.mealTemplates.get(templateId);
  if (!template || !isLive(template)) throw new Error('Saved meal not found');
  const tables = [db.meals, db.logEntries, db.foodUsage, db.foods, db.tableFoods, db.recipes, db.days, db.routines];
  return db.transaction('rw', tables, async () => {
    const meal: Meal = newRecord({ date, name: template.name, time: localTime(now) });
    await db.meals.add(meal);
    for (const item of template.items) {
      if (item.kind === 'food') {
        const food = await getFood(item.foodRef);
        if (!food) throw new SavedMealError('one of its foods is no longer available.');
        if (!hasUnit(food, item.unit)) throw new SavedMealError(`${food.name} no longer has the serving “${item.unit}”.`);
        await logFood(meal.id, item.foodRef, item.amount, item.unit);
      }
      if (item.kind === 'recipe') await logRecipe(meal.id, item.recipeRef, item.amount);
      if (item.kind === 'quick') await quickAdd(meal.id, item.name, item.nutrients);
    }
    await keepDayKind(date);
    return meal;
  });
}
