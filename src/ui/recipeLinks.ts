const withMeal = (path: string, mealId: string | null): string => (mealId ? `${path}?meal=${encodeURIComponent(mealId)}` : path);

/** The recipe screens can be opened while logging a meal. They carry it along, so Back returns to that meal. */
export const recipesPath = (mealId: string | null): string => withMeal('/recipes', mealId);
export const recipePath = (recipeId: string, mealId: string | null): string => withMeal(`/recipes/${recipeId}`, mealId);
export const recipesBack = (mealId: string | null): string => (mealId ? `/meal/${mealId}/add?tab=recipes` : '/');
