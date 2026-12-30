/** Recipes open from a meal being logged or from a day of the food log; anything else falls back to Home. */
const known = (from: string | null): string | null => (from && /^\/(meal|day)\//.test(from) ? from : null);
const carry = (path: string, from: string | null): string => {
  const f = known(from);
  return f ? `${path}?from=${encodeURIComponent(f)}` : path;
};

/** The recipe screens carry where they were opened from, so Back returns there. */
export const recipesPath = (from: string | null): string => carry('/recipes', from);
export const recipePath = (recipeId: string, from: string | null): string => carry(`/recipes/${recipeId}`, from);
export const recipesBack = (from: string | null): string => known(from) ?? '/';
