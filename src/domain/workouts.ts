import type { EntryUnit, Exercise, ExerciseUnit, MuscleGroup, Routine, Workout, WorkoutEntry, WorkoutSet } from '../db/types';
import { parseAmount } from './nutrients';

export const MUSCLE_GROUPS: readonly MuscleGroup[] = [
  'Chest',
  'Back',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Forearms',
  'Quads',
  'Hamstrings',
  'Glutes',
  'Calves',
  'Abs',
];
export const WEIGHT_UNITS: readonly ExerciseUnit[] = ['kg', 'lb'];
export const RPE_VALUES = [6, 7, 8, 9, 10] as const;

export const KG_PER_LB = 0.45359237;

/** A typed weight: 0 or more, at most 2 decimals, decimal comma accepted. Checked on the text, not the float. */
export function parseLift(input: string): number | null {
  const text = input.trim().replace(',', '.');
  if (!/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(text)) return null;
  return Number(text);
}

/** Typed reps (or seconds, for a plank): a whole number from 1 to 999. */
export function parseReps(input: string): number | null {
  const value = parseAmount(input);
  if (value === null || !Number.isInteger(value) || value < 1 || value > 999) return null;
  return value;
}

/**
 * A set's weight in kg, or null when it can't be known: an old plate set whose exercise has no
 * plate weight. `unit` is the unit the set was logged in; the plate weight comes from the exercise.
 */
export function setKg(weight: number | undefined, unit: EntryUnit, exercise: Pick<Exercise, 'plateWeight'>): number | null {
  const w = weight ?? 0;
  switch (unit) {
    case 'kg':
      return w;
    case 'lb':
      return w * KG_PER_LB;
    case 'plates': {
      const plate = exercise.plateWeight;
      if (!plate) return null;
      return w * (plate.unit === 'lb' ? plate.value * KG_PER_LB : plate.value);
    }
  }
}

/**
 * The Finish rule: only ticked sets are kept, entries left with none are dropped, and the workout
 * gets its finish time. If that leaves anything out, the entries as they were are kept for Resume.
 * Null when nothing is ticked.
 */
export function finishedVersion(w: Workout, finishedAt: string, tappedAt: string): Workout | null {
  const entries = w.entries.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done) })).filter((e) => e.sets.length > 0);
  if (entries.length === 0) return null;
  const complete = w.entries.every((e) => e.sets.length > 0 && e.sets.every((s) => s.done));
  return { ...w, entries, finishedAt, beforeFinish: { at: tappedAt, ...(complete ? {} : { entries: w.entries }) } };
}

/** `now` with the items of `before` that were left out put back, each after the one it followed. */
function putBack<T extends { id: string }>(now: T[], before: T[], leftOut: (item: T) => boolean): T[] {
  const result = [...now];
  const indexOf = (item: T) => result.findIndex((r) => r.id === item.id);
  before.forEach((item, i) => {
    if (!leftOut(item) || indexOf(item) >= 0) return;
    const previous = before.slice(0, i).reverse().find((b) => indexOf(b) >= 0);
    result.splice(previous ? indexOf(previous) + 1 : 0, 0, item);
  });
  return result;
}

/**
 * A finished workout back in progress: what Finish left out returns to its place. Anything changed
 * on the finished workout since then stays changed.
 */
export function resumedVersion(w: Workout): Workout {
  const { finishedAt: _finishedAt, beforeFinish, ...open } = w;
  const before = beforeFinish?.entries ?? [];
  const entries = putBack(w.entries, before, (e) => !e.sets.some((s) => s.done)).map((e) => {
    const was = before.find((b) => b.id === e.id);
    return was ? { ...e, sets: putBack(e.sets, was.sets, (s) => !s.done) } : e;
  });
  return { ...open, entries };
}

const HOUR_MS = 3_600_000;
/** This long after a tick the training was over: a later tick is a correction, and Finish was forgotten. */
const SAME_TRAINING_MS = 3 * HOUR_MS;
const between = (from: string, to: string) => Date.parse(to) - Date.parse(from);
/** Whole minutes from one time to another. */
export const minutesBetween = (from: string, to: string): number => Math.round(between(from, to) / 60_000);
const ticks = (w: Workout) => w.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);

/** `after`, remembering the time if a set was ticked since `before`. */
export function noteTicks(before: Workout, after: Workout, now: string): Workout {
  const newTick = ticks(after) > ticks(before) && between(before.lastTickAt ?? before.startedAt, now) <= SAME_TRAINING_MS;
  return newTick ? { ...after, lastTickAt: now } : after;
}

/** True for a workout logged afterwards (older ones aren't marked, but were made well after they "started"). */
export function isPastLog(w: Workout): boolean {
  return w.past === true || between(w.startedAt, w.createdAt) > HOUR_MS;
}

/**
 * When a workout ended, if Finish is tapped `now`: now, or its last tick if that was hours ago.
 * Its start, meaning "no length", for one logged afterwards or when there's no telling.
 */
export function endOf(w: Workout, now: string): string {
  if (isPastLog(w)) return w.startedAt;
  const last = w.lastTickAt ?? w.startedAt;
  return between(last, now) > SAME_TRAINING_MS ? last : now;
}

/**
 * The last tick, when Finish comes one to three hours after it: forgotten, or still going (a ride
 * after the weights)? Only the person knows, so the screen asks. Null when there's nothing to ask.
 */
export function forgottenSince(w: Workout, now: string): string | null {
  if (isPastLog(w) || !w.lastTickAt) return null;
  const gap = between(w.lastTickAt, now);
  return gap > HOUR_MS && gap <= SAME_TRAINING_MS ? w.lastTickAt : null;
}

/** Resume is offered for three hours after Finish was tapped: later, the finished workout can still be corrected. */
export function canResume(w: Workout, now: string): boolean {
  return w.finishedAt !== undefined && w.beforeFinish !== undefined && between(w.beforeFinish.at, now) <= SAME_TRAINING_MS;
}

/** Done, not a warm-up, and with reps: the sets that count. */
export const isWorkingSet = (s: WorkoutSet): boolean => s.done && !s.warmup && s.reps !== undefined;

export type RecapRow = { muscle: MuscleGroup; sets: number; volume: number; change?: number };
export type Recap = { rows: RecapRow[]; leftOut: { name: string; reason: 'plates' }[] };

/**
 * Working sets and volume (kg × reps, × 2 for each side) per muscle group. Muscle group, each side
 * and plate weight are read from the exercises as they are now; the unit from the entry.
 */
export function recapOf(workout: Workout, exercises: Map<string, Exercise>): Recap {
  const totals = new Map<MuscleGroup, { sets: number; volume: number }>();
  const leftOut: Recap['leftOut'] = [];
  for (const entry of workout.entries) {
    const exercise = exercises.get(entry.exerciseId);
    if (!exercise) continue;
    const working = entry.sets.filter(isWorkingSet);
    if (working.length === 0) continue;
    const total = totals.get(exercise.muscle) ?? { sets: 0, volume: 0 };
    let unknown = false;
    for (const s of working) {
      total.sets += 1;
      const kg = setKg(s.weight, entry.unit, exercise);
      if (kg === null) unknown = true;
      else total.volume += kg * (s.reps ?? 0) * (exercise.eachSide ? 2 : 1);
    }
    totals.set(exercise.muscle, total);
    if (unknown && !leftOut.some((l) => l.name === exercise.name)) {
      leftOut.push({ name: exercise.name, reason: 'plates' });
    }
  }
  const rows = MUSCLE_GROUPS.flatMap((muscle) => {
    const t = totals.get(muscle);
    return t ? [{ muscle, ...t }] : [];
  });
  return { rows, leftOut };
}

/** Adds each muscle group's change in volume against the previous recap, where it had that group. */
export function withChanges(now: Recap, previous: Recap | null): Recap {
  if (!previous) return now;
  return {
    ...now,
    rows: now.rows.map((row) => {
      const before = previous.rows.find((r) => r.muscle === row.muscle);
      return before ? { ...row, change: row.volume - before.volume } : row;
    }),
  };
}

/**
 * Sets for a new workout: last time's working sets in order (the last one repeated if there were
 * fewer), else the starting weight with reps empty, else empty. Warm-ups are never copied.
 */
export function prefillSets(count: number, last: WorkoutSet[] | null, startWeight?: number): WorkoutSet[] {
  const source = (last ?? []).filter((s) => !s.warmup);
  return Array.from({ length: count }, (_, i) => {
    const from = source.length > 0 ? source[Math.min(i, source.length - 1)] : undefined;
    return {
      id: crypto.randomUUID(),
      warmup: false,
      done: false,
      weight: from ? from.weight : startWeight,
      reps: from ? from.reps : undefined,
    };
  });
}

const num = (v: number | undefined) => (v === undefined ? '–' : String(v));

/** "27.5×9, 27.5×8" */
export function formatLast(sets: WorkoutSet[]): string {
  return sets.map((s) => `${num(s.weight)}×${num(s.reps)}`).join(', ');
}

/** "4 × 8–12 · RPE 7–8" */
export function formatTarget(t: { sets: number; repsMin: number; repsMax: number; rpeTarget: string }): string {
  const reps = t.repsMin === t.repsMax ? `${t.repsMin}` : `${t.repsMin}–${t.repsMax}`;
  const rpe = t.rpeTarget.trim() ? ` · RPE ${t.rpeTarget.trim()}` : '';
  return `${t.sets} × ${reps}${rpe}`;
}

/** "32:10", or "1:05:10" past an hour. */
export function formatElapsed(fromIso: string, now: Date): string {
  const total = Math.max(0, Math.floor((now.getTime() - new Date(fromIso).getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** The routines planned for a local date's weekday. */
export function routinesForDate(routines: Routine[], date: string): Routine[] {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(y!, m! - 1, d!).getDay();
  return routines.filter((r) => r.weekdays.includes(weekday));
}

/** Minutes between start and finish; null for one in progress or logged afterwards (start = finish). */
export function workoutMinutes(w: Pick<Workout, 'startedAt' | 'finishedAt'>): number | null {
  if (!w.finishedAt) return null;
  const minutes = minutesBetween(w.startedAt, w.finishedAt);
  return minutes > 0 ? minutes : null;
}

/** A finished workout with a typed length: the start stays, the end moves. */
export function withMinutes(w: Workout, minutes: number): Workout {
  return { ...w, finishedAt: new Date(Date.parse(w.startedAt) + minutes * 60_000).toISOString() };
}

/** "45 min", "1 h", "1 h 12 min" */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 ? `${h} h` : '', m > 0 || h === 0 ? `${m} min` : ''].filter(Boolean).join(' ');
}

type UnitData = { exercises: Exercise[]; routines: Routine[]; workouts: Workout[] };

/**
 * The one-time move to kg and lb only. Exercises in plates or bodyweight become kg; start weights
 * that were plate counts are cleared; bodyweight entries become kg (an empty weight meant +0, so 0).
 * Old plate entries stay as logged: "16 plates" can't become kg without a plate weight.
 * Returns only the records it changed, each stamped `now` (or, with `now` null, keeping its own
 * `updatedAt`, for records from a backup file). Units are read as plain strings because old records
 * hold values the current types don't allow.
 */
export function cleanUpUnits(data: UnitData, now: string | null): UnitData {
  const stamp = <T extends { updatedAt: string }>(r: T): T => (now === null ? r : { ...r, updatedAt: now });
  const unitOf = (r: { unit: string }) => r.unit;
  const fromPlates = new Set(data.exercises.filter((e) => unitOf(e) === 'plates').map((e) => e.id));
  const exercises = data.exercises
    .filter((e) => unitOf(e) === 'plates' || unitOf(e) === 'bodyweight')
    .map((e) => stamp({ ...e, unit: 'kg' as const }));
  const routines = data.routines
    .filter((r) => r.items.some((i) => fromPlates.has(i.exerciseId) && i.startWeight !== undefined))
    .map((r) =>
      stamp({
        ...r,
        items: r.items.map((i) => {
          if (!fromPlates.has(i.exerciseId)) return i;
          const { startWeight: _plates, ...rest } = i;
          return rest;
        }),
      }),
    );
  const isBodyweight = (e: WorkoutEntry) => unitOf(e) === 'bodyweight';
  const workouts = data.workouts
    .filter((w) => w.entries.some(isBodyweight))
    .map((w) =>
      stamp({
        ...w,
        entries: w.entries.map((e) =>
          isBodyweight(e) ? { ...e, unit: 'kg' as const, sets: e.sets.map((s) => ({ ...s, weight: s.weight ?? 0 })) } : e,
        ),
      }),
    );
  return { exercises, routines, workouts };
}
