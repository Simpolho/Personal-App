import { localTime } from '../domain/dates';
import { db } from './db';
import { getFood } from './foods';
import { getMealView, keepDayKind, logFood, quickAdd } from './log';
import { isLive, newRecord, softDeleted, touched } from './records';
import { logRecipe } from './recipes';
import type { Meal, MealTemplate, TemplateItem } from './types';

/** A saved meal that can't be repeated; the message says which food is the problem. */
export class SavedMealError extends Error {}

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
  const items: TemplateItem[] = view.entries.map((e) => {
    if (e.foodRef) return { kind: 'food', foodRef: e.foodRef, amount: e.amount, unit: e.unit };
    if (e.recipeRef) return { kind: 'recipe', recipeRef: e.recipeRef, amount: e.amount };
    return { kind: 'quick', name: e.nameSnapshot, nutrients: e.nutrientsSnapshot };
  });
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
  const created = await db.transaction('rw', [db.meals, db.logEntries, db.foodUsage, db.foods, db.tableFoods, db.recipes], async () => {
    const meal: Meal = newRecord({ date, name: template.name, time: localTime(now) });
    await db.meals.add(meal);
    for (const item of template.items) {
      if (item.kind === 'food') {
        const food = await getFood(item.foodRef);
        if (!food) throw new SavedMealError('one of its foods is no longer available.');
        const base = food.basis === '100g' ? 'g' : 'ml';
        if (item.unit !== base && !food.servings.some((s) => s.label === item.unit)) {
          throw new SavedMealError(`${food.name} no longer has the serving “${item.unit}”.`);
        }
        await logFood(meal.id, item.foodRef, item.amount, item.unit);
      }
      if (item.kind === 'recipe') await logRecipe(meal.id, item.recipeRef, item.amount);
      if (item.kind === 'quick') await quickAdd(meal.id, item.name, item.nutrients);
    }
    return meal;
  });
  await keepDayKind(date);
  return created;
}
