import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { listRecipes, recipeNutrientsPerPortion } from '../../db/recipes';
import { formatNutrient } from '../../domain/nutrients';
import { Screen } from '../components/ui';
import { recipePath, recipesBack } from '../recipeLinks';
import { btnPrimary, card, row } from '../styles';

export function RecipesScreen() {
  const [params] = useSearchParams();
  const from = params.get('from');
  const recipes = useLiveQuery(async () => {
    const list = await listRecipes();
    return Promise.all(list.map(async (recipe) => ({ recipe, perPortion: await recipeNutrientsPerPortion(recipe) })));
  }, []);

  return (
    <Screen title="Recipes" back={recipesBack(from)}>
      <Link to={recipePath('new', from)} className={`${btnPrimary} w-full`}>
        New recipe
      </Link>
      {recipes && recipes.length === 0 && <p className="px-1 text-muted">No recipes yet.</p>}
      {recipes && recipes.length > 0 && (
        <ul className={`${card} divide-y divide-line overflow-hidden`}>
          {recipes.map(({ recipe, perPortion }) => (
            <li key={recipe.id}>
              <Link to={recipePath(recipe.id, from)} className={row}>
                <span>{recipe.name}</span>
                <span className="shrink-0 text-sm tabular-nums text-muted">
                  {`${formatNutrient('kcal', perPortion.kcal ?? 0)} kcal per portion`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
