import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { firstEntryAt, getDay, removeEmptyMeals, setDayKind } from '../../db/log';
import { getDayTargets } from '../../db/targets';
import { addWater, getWaterSettings, undoWater, waterTotal } from '../../db/water';
import { listWeights } from '../../db/weight';
import { getActiveWorkout } from '../../db/workouts';
import { backupDue } from '../../domain/backup';
import { formatDayLabel } from '../../domain/dates';
import { average7, formatChange, formatKg, weeklyChange } from '../../domain/weight';
import { isUpdateReady, onUpdateReady, restartIntoUpdate } from '../../pwa/updates';
import { TotalsCard } from '../components/TotalsCard';
import { ScreenFrame } from '../components/ui';
import { formatLitres } from '../format';
import { btnPrimary, btnSecondary, card, sectionTitle } from '../styles';
import { useToday } from '../useToday';


function WaterCard({ today }: { today: string }) {
  const water = useLiveQuery(async () => ({ total: await waterTotal(today), settings: await getWaterSettings() }), [today]);
  if (!water) return <section aria-label="Water" className={`${card} h-36`} />;
  const { total, settings } = water;
  return (
    <section aria-label="Water" className={`${card} space-y-3 p-4`}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Water</h2>
        <p className="tabular-nums text-muted">{`${formatLitres(total)} / ${formatLitres(settings.targetMl)} L`}</p>
      </div>
      <div
        role="progressbar"
        aria-label="Water"
        aria-valuemin={0}
        aria-valuemax={settings.targetMl}
        aria-valuenow={total}
        className="h-2 overflow-hidden rounded-full bg-raised"
      >
        <div className="h-full rounded-full bg-accent-soft" style={{ width: `${Math.min(100, (total / settings.targetMl) * 100)}%` }} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" className={btnSecondary} onClick={() => void addWater(today, settings.smallMl)}>
          {`+${settings.smallMl} ml`}
        </button>
        <button type="button" className={btnSecondary} onClick={() => void addWater(today, settings.largeMl)}>
          {`+${settings.largeMl} ml`}
        </button>
        <button type="button" className={btnSecondary} disabled={total === 0} onClick={() => void undoWater(today)}>
          Undo
        </button>
      </div>
    </section>
  );
}

function WeightCard({ today }: { today: string }) {
  const weights = useLiveQuery(() => listWeights(), []);
  if (!weights) return <section aria-label="Weight card" className={`${card} h-28`} />;
  const upToToday = weights.filter((w) => w.date <= today);
  const latest = upToToday.at(-1);
  if (!latest) {
    return (
      <section aria-label="Weight card" className={`${card} flex items-center justify-between gap-3 p-4`}>
        <p className="text-muted">No weight yet</p>
        <Link to="/weight" className={btnPrimary}>
          Log weight
        </Link>
      </section>
    );
  }
  const avg = average7(weights, today);
  const change = weeklyChange(weights, today);
  const weighedToday = weights.some((w) => w.date === today);
  return (
    <section aria-label="Weight card" className={`${card} overflow-hidden`}>
      <Link to="/weight" aria-label="Weight" className="block space-y-1 p-4 active:bg-raised">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">Weight</h2>
          <p className="text-xl font-semibold tabular-nums">{`${formatKg(latest.kg)} kg`}</p>
        </div>
        <p className="flex justify-between gap-3 text-sm tabular-nums text-muted">
          <span>{avg !== null ? `7-day avg ${formatKg(avg)} kg` : '7-day avg –'}</span>
          {change !== null && <span>{`${formatChange(change)} kg/wk`}</span>}
        </p>
      </Link>
      {!weighedToday && (
        <div className="flex items-center justify-between gap-3 border-t border-warn/30 bg-warn/15 px-4 py-2">
          <p className="text-sm font-medium text-warn">Not weighed today</p>
          <Link to="/weight" className={btnPrimary}>
            Log weight
          </Link>
        </div>
      )}
    </section>
  );
}

/** How recently a workout must have been changed for opening the app to go straight back to it. */
const RESUME_WITHIN_MS = 3 * 60 * 60 * 1000;

/**
 * Whether this page load has already decided about jumping back into a workout. It's a module
 * variable, so it starts over only when the app is opened or reloaded, never when the person swipes
 * back to Home (iOS Home Screen apps move through history with swipes).
 */
let launchChecked = false;

/** Where the app opens: today's food, water and weight at a glance. */
export function HomeScreen() {
  const today = useToday();
  const navigate = useNavigate();
  // Wrapped so "still loading" (undefined) differs from "no workout in progress".
  const loaded = useLiveQuery(async () => ({ active: await getActiveWorkout() }), []);
  const active = loaded?.active;
  // On the first Home of a page load: if a workout was changed in the last 3 hours, iPhone closed
  // the app mid-workout, so go back to it.
  useEffect(() => {
    if (launchChecked || loaded === undefined) return;
    launchChecked = true;
    const w = loaded.active;
    if (w && Date.now() - new Date(w.updatedAt).getTime() < RESUME_WITHIN_MS) navigate(`/workout/${w.id}`, { replace: true });
  }, [loaded, navigate]);
  // A meal left with nothing in it (New meal, then back) doesn't stay on the day.
  useEffect(() => {
    void removeEmptyMeals(today);
  }, [today]);
  const day = useLiveQuery(() => getDay(today), [today]);
  const dayTargets = useLiveQuery(() => getDayTargets(today), [today]);
  const updateReady = useSyncExternalStore(onUpdateReady, isUpdateReady);
  const reminder = useLiveQuery(async () => {
    const lastExportAt = (await db.settings.get('settings'))?.lastExportAt;
    if (!backupDue(lastExportAt, lastExportAt ? undefined : await firstEntryAt(), new Date())) return null;
    return lastExportAt ? 'Last backup over 14 days ago' : 'No backup yet';
  }, []);

  return (
    <ScreenFrame
      header={
        <div className="flex min-h-12 items-center justify-between px-4">
          <h1 className="text-lg font-semibold">{formatDayLabel(today)}</h1>
          <Link to="/settings" aria-label="Settings" className="flex size-11 items-center justify-center text-2xl text-muted">
            <span aria-hidden="true">⚙</span>
          </Link>
        </div>
      }
    >
        {updateReady && (
          <section aria-label="App update" className={`${card} flex items-center justify-between gap-3 p-4`}>
            <span className="font-medium">Update ready</span>
            <button type="button" className={btnPrimary} onClick={restartIntoUpdate}>
              Restart
            </button>
          </section>
        )}
        {reminder && (
          <Link to="/settings" className="block rounded-xl bg-warn/15 p-3 text-sm font-medium text-warn ring-1 ring-warn/30">
            {`${reminder} — Export now`}
          </Link>
        )}
        {active && (
          <section aria-label="Workout in progress" className={`${card} flex items-center justify-between gap-3 p-4`}>
            <span className="min-w-0 truncate font-medium">{`${active.name} in progress`}</span>
            <Link to={`/workout/${active.id}`} className={btnPrimary}>
              Resume workout
            </Link>
          </section>
        )}
        <TotalsCard
          totals={day?.totals ?? {}}
          targets={dayTargets?.targets ?? null}
          loading={day === undefined || dayTargets === undefined}
          kind={dayTargets?.split ? dayTargets.kind : undefined}
          onKindChange={(kind) => void setDayKind(today, kind)}
        />
        <WaterCard today={today} />
        <WeightCard today={today} />
        <nav className="space-y-2">
          <h2 className={`${sectionTitle} sr-only`}>Go to</h2>
          <Link to={`/day/${today}/log`} className={`${btnPrimary} w-full`}>
            + Log food
          </Link>
          <Link to={`/day/${today}`} className={`${btnSecondary} w-full`}>
            Food log
          </Link>
          <Link to="/workouts" className={`${btnSecondary} w-full`}>
            Workouts
          </Link>
        </nav>
    </ScreenFrame>
  );
}
