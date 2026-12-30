import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { getDay, removeEmptyMeals, setDayComplete, setDayKind } from '../../db/log';
import { getDayTargets } from '../../db/targets';
import { addDays, formatDayLabel } from '../../domain/dates';
import { formatNutrient } from '../../domain/nutrients';
import { TotalsCard } from '../components/TotalsCard';
import { ScreenFrame } from '../components/ui';
import { describeAmount } from '../format';
import { recipesPath } from '../recipeLinks';
import { btnPrimary, btnSecondary, card } from '../styles';
import { useToday } from '../useToday';

const arrow = 'flex size-11 items-center justify-center rounded-full text-2xl text-accent-soft active:bg-raised';

export function TodayScreen() {
  const { date = '' } = useParams();
  const navigate = useNavigate();
  const today = useToday();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);

  const day = useLiveQuery(() => (valid ? getDay(date) : undefined), [date, valid]);
  const dayTargets = useLiveQuery(() => (valid ? getDayTargets(date) : null), [date, valid]);

  // A meal left with nothing in it (New meal, then back) doesn't stay on the day.
  useEffect(() => {
    if (valid) void removeEmptyMeals(date);
  }, [date, valid]);

  if (!valid) return <Navigate to="/" replace />;

  const meals = day?.meals ?? [];

  return (
    <ScreenFrame
      footer={
        <button type="button" className={`${btnPrimary} w-full`} onClick={() => navigate(`/day/${date}/log`)}>
          Log food
        </button>
      }
      header={
        <div className="flex min-h-12 items-center justify-between px-2">
          <Link to="/" aria-label="Home" className={arrow}>
            <span aria-hidden="true">⌂</span>
          </Link>
          <button type="button" aria-label="Previous day" className={arrow} onClick={() => navigate(`/day/${addDays(date, -1)}`)}>
            <span aria-hidden="true">‹</span>
          </button>
          <div className="text-center leading-tight">
            <h1 className="text-lg font-semibold">{formatDayLabel(date)}</h1>
            {date !== today && (
              <Link to={`/day/${today}`} className="text-sm font-medium text-accent-soft">
                Back to today
              </Link>
            )}
          </div>
          <button type="button" aria-label="Next day" className={arrow} onClick={() => navigate(`/day/${addDays(date, 1)}`)}>
            <span aria-hidden="true">›</span>
          </button>
          <span aria-hidden="true" className="size-11" />
        </div>
      }
    >
        <TotalsCard
          totals={day?.totals ?? {}}
          targets={dayTargets?.targets ?? null}
          loading={day === undefined || dayTargets === undefined}
          kind={dayTargets?.split ? dayTargets.kind : undefined}
          onKindChange={(kind) => void setDayKind(date, kind)}
        />

        {day === undefined ? null : meals.length === 0 ? (
          <p className="px-1 text-muted">Nothing logged yet.</p>
        ) : (
          meals.map(({ meal, entries, totals }) => (
            <Link key={meal.id} to={`/meal/${meal.id}`} className={`${card} block p-4 active:bg-raised`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-semibold">{`${meal.name} · ${meal.time}`}</h2>
                <span className="shrink-0 text-sm font-medium tabular-nums text-muted">
                  {`${formatNutrient('kcal', totals.kcal ?? 0)} kcal`}
                </span>
              </div>
              {entries.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {entries.map((entry) => {
                    const amount = describeAmount(entry.amount, entry.unit);
                    return (
                      <li key={entry.id} className="flex justify-between gap-3">
                        <span>
                          {entry.nameSnapshot}
                          {amount && <span className="text-muted">{`, ${amount}`}</span>}
                        </span>
                        <span className="shrink-0 tabular-nums text-muted">
                          {formatNutrient('kcal', entry.nutrientsSnapshot.kcal)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Link>
          ))
        )}

        <label className={`${card} flex min-h-11 items-center gap-3 px-4 py-2`}>
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={day?.complete ?? false}
            onChange={(e) => void setDayComplete(date, e.target.checked)}
          />
          Day complete
        </label>

        <Link to={recipesPath(`/day/${date}`)} className={`${btnSecondary} w-full`}>
          Recipes
        </Link>
    </ScreenFrame>
  );
}
