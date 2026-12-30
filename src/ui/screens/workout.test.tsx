import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { db, resetDb } from '../../db/db';
import type { Exercise, Routine, Workout } from '../../db/types';
import { finishWorkout, saveExercise, saveRoutine, saveWorkout, startWorkout } from '../../db/workouts';
import { renderAt, user } from '../../test/render';

let bench: Exercise;
let raise: Exercise;
let upperA: Routine;

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-16T10:00:00Z'));
  bench = await saveExercise({ name: 'Bench', muscle: 'Chest', unit: 'kg', eachSide: false, note: 'elbows in' });
  raise = await saveExercise({ name: 'Raise', muscle: 'Shoulders', unit: 'lb', eachSide: false, note: '' });
  upperA = await saveRoutine({
    name: 'Upper A',
    weekdays: [1],
    items: [
      { exerciseId: bench.id, sets: 3, repsMin: 5, repsMax: 9, rpeTarget: '≤8', startWeight: 27.5 },
      { exerciseId: raise.id, sets: 2, repsMin: 14, repsMax: 18, rpeTarget: '9', startWeight: 10 },
    ],
  });
});

/** A finished Upper A on 2026-11-16 with Bench 25×8, 25×7. */
async function history() {
  const w = await startWorkout({ routineId: upperA.id, date: '2026-11-16' });
  const entries = w.entries.map((e, i) =>
    i === 0 ? { ...e, sets: e.sets.slice(0, 2).map((s, j) => ({ ...s, weight: 25, reps: j === 0 ? 8 : 7, done: true })) } : e,
  );
  await saveWorkout({ ...w, entries });
  await finishWorkout(w.id);
}

async function start(at = '2026-11-23T10:00:00Z'): Promise<Workout> {
  vi.setSystemTime(new Date(at));
  return startWorkout({ routineId: upperA.id, date: '2026-11-23' });
}
const stored = async (id: string) => (await db.workouts.get(id))!;
const exerciseRegion = (name: string) => screen.findByRole('region', { name });
/** Taps Finish and gives the question that opens. */
async function tapFinish() {
  await user.click(screen.getByRole('button', { name: 'Finish' }));
  return screen.findByRole('dialog');
}
/** Taps Finish and answers its question. */
const finishWith = async (answer: string) => user.click(within(await tapFinish()).getByRole('button', { name: answer }));
const buttonsOf = (dialog: HTMLElement) => within(dialog).getAllByRole('button').map((b) => b.textContent);

test('shows each exercise with its target, last time, note and pre-filled sets', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  expect(b.getByText('3 × 5–9 · RPE ≤8')).toBeInTheDocument();
  expect(await b.findByText('Last: 25×8, 25×7')).toBeInTheDocument();
  expect(b.getByLabelText('Note')).toHaveValue('elbows in');
  expect(b.getByLabelText('Set 1 weight')).toHaveValue('25');
  expect(b.getByLabelText('Set 1 reps')).toHaveValue('8');
  expect(b.getByLabelText('Set 3 reps')).toHaveValue('7');
  const r = within(await exerciseRegion('Raise'));
  expect(r.getByLabelText('Set 1 weight')).toHaveValue('10');
  expect(r.getByLabelText('Set 1 reps')).toHaveValue('');
  expect(screen.getByRole('heading', { name: 'Upper A' })).toBeInTheDocument();
});

test('a set done as planned is one tap', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  expect(b.getByRole('button', { name: 'Done set 1' })).toHaveAttribute('aria-pressed', 'true');
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[0]?.done).toBe(true));
});

test('typed reps are kept; a weight that is not a number is not saved', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.clear(b.getByLabelText('Set 2 reps'));
  await user.type(b.getByLabelText('Set 2 reps'), '9');
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[1]).toMatchObject({ reps: 9, done: true }));
  await user.type(b.getByLabelText('Set 3 weight'), 'abc');
  expect(b.getByLabelText('Set 3 weight')).toHaveAttribute('aria-invalid', 'true');
  await new Promise((r) => setTimeout(r, 50));
  expect((await stored(w.id)).entries[0]?.sets[2]?.weight).toBe(25);
  await user.tab();
  expect(b.getByLabelText('Set 3 weight')).toHaveValue('25');
});

test('quick taps on several sets are all kept', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  await user.click(b.getByRole('button', { name: 'Done set 3' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets.map((s) => s.done)).toEqual([true, true, true]));
});

test('RPE is picked under a ticked set, and tapping it again clears it', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.click(b.getByRole('button', { name: 'RPE 8 for set 1' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[0]?.rpe).toBe(8));
  expect(b.getByRole('button', { name: 'RPE 8 for set 1' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(b.getByRole('button', { name: 'RPE 8 for set 1' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[0]?.rpe).toBeUndefined());
});

test('warm-ups go first; + Set copies the last set; a set can be removed', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: '+ Warm-up' }));
  expect(b.getByLabelText('Warm-up 1 weight')).toHaveValue('');
  await user.click(b.getByRole('button', { name: '+ Set' }));
  expect(b.getByLabelText('Set 4 weight')).toHaveValue('25');
  expect(b.getByLabelText('Set 4 reps')).toHaveValue('7');
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets.map((s) => s.warmup)).toEqual([true, false, false, false, false]));
  await user.click(b.getByRole('button', { name: 'Remove set 4' }));
  expect(b.queryByLabelText('Set 4 weight')).toBeNull();
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets).toHaveLength(4));
});

test("the note belongs to the exercise and shows next time", async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const r = within(await exerciseRegion('Raise'));
  await user.type(r.getByLabelText('Note'), 'seat 4');
  await user.tab();
  await waitFor(async () => expect((await db.exercises.get(raise.id))?.note).toBe('seat 4'));
});

test('everything typed is saved as you go, ticked or not', async () => {
  const w = await start();
  const view = renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.type(b.getByLabelText('Set 1 reps'), '10');
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.type(b.getByLabelText('Set 2 reps'), '9');
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[1]?.reps).toBe(9));
  view.unmount();
  renderAt(`#/workout/${w.id}`);
  const again = within(await exerciseRegion('Bench'));
  expect(again.getByLabelText('Set 1 reps')).toHaveValue('10');
  expect(again.getByRole('button', { name: 'Done set 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(again.getByLabelText('Set 2 reps')).toHaveValue('9');
});

test('Finish keeps the ticked sets and opens the recap', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.type(b.getByLabelText('Set 1 reps'), '8');
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await finishWith('Finish');
  await waitFor(() => expect(window.location.hash).toBe(`#/workout/${w.id}/recap`));
  const saved = await stored(w.id);
  expect(saved.finishedAt).toBeDefined();
  expect(saved.entries.map((e) => e.sets.length)).toEqual([1]);
});

test('Finish with nothing ticked offers to discard the workout', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  await exerciseRegion('Bench');
  const question = await tapFinish();
  expect(question).toHaveAccessibleName('Nothing is ticked');
  expect(buttonsOf(question)).toEqual(['Discard workout', 'Keep going']);
  await user.click(within(question).getByRole('button', { name: 'Discard workout' }));
  await waitFor(() => expect(window.location.hash).toBe('#/workouts'));
  expect((await stored(w.id)).deletedAt).toBeDefined();
});

test('a workout running past midnight stays open and keeps its date', async () => {
  const w = await start('2026-11-23T23:30:00Z');
  renderAt(`#/workout/${w.id}`);
  await exerciseRegion('Bench');
  vi.setSystemTime(new Date('2026-11-24T00:30:00Z'));
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await new Promise((r) => setTimeout(r, 50));
  expect(window.location.hash).toBe(`#/workout/${w.id}`);
  expect(screen.getByRole('region', { name: 'Bench' })).toBeInTheDocument();
  expect((await stored(w.id)).date).toBe('2026-11-23');
});

test('a finished workout can be corrected, moved to another date, or deleted', async () => {
  await history();
  const [done] = await db.workouts.toArray();
  renderAt(`#/workout/${done!.id}`);
  const b = within(await exerciseRegion('Bench'));
  expect(screen.queryByRole('button', { name: 'Finish' })).toBeNull();
  await user.clear(b.getByLabelText('Set 1 weight'));
  await user.type(b.getByLabelText('Set 1 weight'), '27,5');
  await waitFor(async () => expect((await stored(done!.id)).entries[0]?.sets[0]?.weight).toBe(27.5));
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-14' } });
  await waitFor(async () => expect((await stored(done!.id)).date).toBe('2026-11-14'));
  const moved = await stored(done!.id);
  expect(moved.startedAt).toBe(new Date(new Date(done!.startedAt).getTime() - 2 * 86_400_000).toISOString());
  expect(new Date(moved.finishedAt!).getTime() - new Date(moved.startedAt).getTime()).toBe(
    new Date(done!.finishedAt!).getTime() - new Date(done!.startedAt).getTime(),
  );
  await user.click(screen.getByRole('button', { name: 'Delete workout' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(window.location.hash).toBe('#/workouts'));
  expect((await stored(done!.id)).deletedAt).toBeDefined();
});
test('a save that fails is shown, can be retried, and Finish keeps what the screen shows', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.type(b.getByLabelText('Set 1 reps'), '8');
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[0]?.done).toBe(true));
  await user.clear(b.getByLabelText('Set 2 reps'));
  await user.type(b.getByLabelText('Set 2 reps'), '7');
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[1]?.reps).toBe(7));
  const put = vi.spyOn(db.workouts, 'put').mockRejectedValueOnce(new Error('connection closed'));
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  expect(await screen.findByText('Not saved')).toBeInTheDocument();
  put.mockRestore();
  await finishWith('Finish');
  await waitFor(() => expect(window.location.hash).toBe(`#/workout/${w.id}/recap`));
  const saved = await stored(w.id);
  expect(saved.finishedAt).toBeDefined();
  expect(saved.entries[0]?.sets.map((s) => s.reps)).toEqual([8, 7]);
});

test('Retry saves the latest sets after a failed save', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await waitFor(async () => expect(await stored(w.id)).toBeDefined());
  const put = vi.spyOn(db.workouts, 'put').mockRejectedValueOnce(new Error('connection closed'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await screen.findByText('Not saved');
  put.mockRestore();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByText('Not saved')).toBeNull());
  expect((await stored(w.id)).entries[0]?.sets[0]?.done).toBe(true);
});

test('ticking sets does not look through past workouts again', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await b.findByText('Last: 25×8, 25×7');
  const where = vi.spyOn(db.workouts, 'where');
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[1]?.done).toBe(true));
  await new Promise((r) => setTimeout(r, 50));
  expect(where).not.toHaveBeenCalled();
  where.mockRestore();
});

test('removing a ticked set asks first; RPE buttons are full-size tap targets', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  expect(b.getByRole('button', { name: 'RPE 8 for set 1' }).className).toMatch(/min-h-11/);
  await user.click(b.getByRole('button', { name: 'Remove set 1' }));
  const dialog = await screen.findByRole('dialog');
  expect(b.getByLabelText('Set 1 weight')).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets).toHaveLength(2));
});

test('a weight typed with a decimal comma is not marked wrong halfway', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  const field = b.getByLabelText('Set 1 weight');
  await user.clear(field);
  await user.type(field, '18,');
  expect(field).not.toHaveAttribute('aria-invalid');
  await user.type(field, '1');
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[0]?.weight).toBe(18.1));
  expect(field).not.toHaveAttribute('aria-invalid');
});
test("a finished workout's date is shown by the app itself, centred", async () => {
  await history();
  const [done] = await db.workouts.toArray();
  renderAt(`#/workout/${done!.id}`);
  expect(await screen.findByText('Mon 16 Nov 2026')).toHaveClass('justify-center');
});

test('kg / lb can be switched mid-workout, and the exercise remembers it', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const region = await exerciseRegion('Bench');
  await user.click(within(region).getByRole('button', { name: 'Options for Bench' }));
  const units = within(region).getByRole('radiogroup', { name: 'Unit' });
  expect(within(units).getByRole('radio', { name: 'kg' })).toHaveAttribute('aria-checked', 'true');
  await user.click(within(units).getByRole('radio', { name: 'lb' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]!.unit).toBe('lb'));
  expect((await stored(w.id)).entries[0]!.sets.map((s) => s.weight)).toEqual([27.5, 27.5, 27.5]);
  expect(within(region).getAllByText('lb').length).toBeGreaterThanOrEqual(3);
  await waitFor(async () => expect((await db.exercises.get(bench.id))!.unit).toBe('lb'));
});

test('on a finished workout the switch corrects only that workout', async () => {
  await history();
  const done = (await db.workouts.toArray())[0]!;
  renderAt(`#/workout/${done.id}`);
  const region = await exerciseRegion('Bench');
  await user.click(within(region).getByRole('button', { name: 'Options for Bench' }));
  await user.click(within(within(region).getByRole('radiogroup', { name: 'Unit' })).getByRole('radio', { name: 'lb' }));
  await waitFor(async () => expect((await stored(done.id)).entries[0]!.unit).toBe('lb'));
  expect((await db.exercises.get(bench.id))!.unit).toBe('kg');
});

test('a finished plates entry has no unit switch', async () => {
  await history();
  const done = (await db.workouts.toArray())[0]!;
  await db.workouts.put({ ...done, entries: done.entries.map((e, i) => (i === 0 ? { ...e, unit: 'plates' as const } : e)) });
  renderAt(`#/workout/${done.id}`);
  const region = await exerciseRegion('Bench');
  await user.click(within(region).getByRole('button', { name: 'Options for Bench' }));
  expect(within(region).getByRole('button', { name: 'Swap' })).toBeInTheDocument();
  expect(within(region).queryByRole('radiogroup', { name: 'Unit' })).toBeNull();
});

test("tapping an exercise's name opens its history and Back returns to the workout with nothing lost", async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.type(b.getByLabelText('Set 1 reps'), '9');
  await user.click(b.getByRole('button', { name: 'Bench history' }));
  expect(await screen.findByText('No sessions yet.')).toBeInTheDocument();
  expect((await stored(w.id)).entries[0]?.sets[0]?.reps).toBe(9);
  await user.click(screen.getByRole('link', { name: 'Back' }));
  const again = within(await exerciseRegion('Bench'));
  expect(again.getByLabelText('Set 1 reps')).toHaveValue('9');
});

test('a set is not ticked without reps: the reps box is opened and the screen says why', async () => {
  const w = await start(); // never done before, so the reps are empty
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  expect(b.getByRole('alert')).toHaveTextContent('Add the reps first');
  expect(b.getByLabelText('Set 1 reps')).toHaveFocus();
  expect(b.getByRole('button', { name: 'Done set 1' })).toHaveAttribute('aria-pressed', 'false');
  await user.type(b.getByLabelText('Set 1 reps'), '8');
  expect(b.queryByRole('alert')).toBeNull();
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]?.sets[0]).toMatchObject({ reps: 8, done: true }));
});
test('a ticked set keeps its reps if the box is left empty, stays ticked, and is kept by Finish', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  await user.clear(b.getByLabelText('Set 2 reps'));
  await user.click(b.getByLabelText('Set 2 weight')); // leaves the reps empty
  expect(b.getByLabelText('Set 2 reps')).toHaveValue('7');
  expect(b.getByRole('button', { name: 'Done set 2' })).toHaveAttribute('aria-pressed', 'true');
  await user.clear(b.getByLabelText('Set 2 reps'));
  await user.type(b.getByLabelText('Set 2 reps'), '6');
  await finishWith('Finish');
  await screen.findByRole('heading', { name: /done/ });
  expect((await stored(w.id)).entries[0]!.sets.map((x) => [x.reps, x.done])).toEqual([[8, true], [6, true]]);
});
test('a set that is not ticked can have its reps emptied', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.clear(b.getByLabelText('Set 1 reps'));
  await user.tab();
  await waitFor(async () => expect((await stored(w.id)).entries[0]!.sets[0]!.reps).toBeUndefined());
});
test('a warm-up can be ticked without reps', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: '+ Warm-up' }));
  await user.click(b.getByRole('button', { name: 'Done warm-up 1' }));
  expect(b.getByRole('button', { name: 'Done warm-up 1' })).toHaveAttribute('aria-pressed', 'true');
});
test('when Finish is forgotten until the next morning, the workout ends at its last ticked set', async () => {
  await history();
  const w = await start('2026-11-23T18:00:00Z');
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  vi.setSystemTime(new Date('2026-11-23T18:20:00Z'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  vi.setSystemTime(new Date('2026-11-23T19:05:00Z'));
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  vi.setSystemTime(new Date('2026-11-24T08:30:00Z'));
  const question = await tapFinish();
  expect(question).toHaveTextContent('Your last ticked set was at 19:05, 13 h 25 min before you tapped Finish.');
  expect(buttonsOf(question)).toEqual(['Finish at 19:05 · 1 h 5 min', 'Keep going']);
  await user.click(within(question).getByRole('button', { name: /^Finish at/ }));
  expect(await screen.findByRole('heading', { name: 'Upper A · done · 1 h 5 min' })).toBeInTheDocument();
});
test('Finish an hour or more after the last set asks which it was: forgotten, or still going', async () => {
  await history();
  const run = async (answer: string) => {
    const w = await start('2026-11-23T18:00:00Z');
    const view = renderAt(`#/workout/${w.id}`);
    const b = within(await exerciseRegion('Bench'));
    vi.setSystemTime(new Date('2026-11-23T18:45:00Z'));
    await user.click(b.getByRole('button', { name: 'Done set 1' }));
    vi.setSystemTime(new Date('2026-11-23T19:55:00Z')); // 70 minutes on the bike, or at home on the sofa
    const question = await tapFinish();
    expect(question).toHaveTextContent('Your last ticked set was at 18:45, 1 h 10 min before you tapped Finish.');
    expect(buttonsOf(question)).toEqual(['Finish at 18:45 · 45 min', 'Finish at 19:55 · 1 h 55 min', 'Keep going']);
    await user.click(within(question).getByRole('button', { name: answer }));
    const title = (await screen.findByRole('heading', { name: /done/ })).textContent;
    view.unmount();
    return title;
  };
  expect(await run('Finish at 18:45 · 45 min')).toBe('Upper A · done · 45 min');
  expect(await run('Finish at 19:55 · 1 h 55 min')).toBe('Upper A · done · 1 h 55 min');
});
test('a note typed just before switching kg / lb is kept', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Raise'));
  await user.click(b.getByRole('button', { name: 'Options for Raise' }));
  await user.type(b.getByLabelText('Note'), 'seat 4');
  await user.click(b.getByRole('radio', { name: 'kg' })); // leaving the box and switching is one tap
  await waitFor(async () => expect(await db.exercises.get(raise.id)).toMatchObject({ note: 'seat 4', unit: 'kg' }));
});
test("a finished workout can't be moved to a future date", async () => {
  await history();
  const [done] = await db.workouts.toArray();
  renderAt(`#/workout/${done!.id}`);
  await exerciseRegion('Bench');
  expect(screen.getByLabelText('Date')).toHaveAttribute('max', '2026-11-16');
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-17' } });
  expect(await screen.findByRole('alert')).toHaveTextContent("The date can't be in the future");
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  await waitFor(async () => expect((await stored(done!.id)).date).toBe('2026-11-15'));
  expect(screen.queryByRole('alert')).toBeNull();
});
test("an exercise deleted since doesn't lead to its history, which is gone", async () => {
  await history();
  const [done] = await db.workouts.toArray();
  await db.exercises.put({ ...bench, deletedAt: '2026-11-16T12:00:00.000Z' });
  renderAt(`#/workout/${done!.id}`);
  const b = within(await exerciseRegion('Bench'));
  expect(b.getByRole('heading', { name: 'Bench' })).toBeInTheDocument();
  expect(b.queryByRole('button', { name: 'Bench history' })).toBeNull();
});
test('the same exercise in kg and in lb shows the last time of each', async () => {
  const past = await start('2026-11-20T10:00:00Z');
  const entry = past.entries[0]!;
  const sets = (weight: number) => [{ id: crypto.randomUUID(), warmup: false, done: true, weight, reps: 8 }];
  const both = [{ ...entry, id: 'kg', sets: sets(60) }, { ...entry, id: 'lb', unit: 'lb' as const, sets: sets(135) }];
  await saveWorkout({ ...past, entries: both });
  await finishWorkout(past.id);
  const w = await start();
  await saveWorkout({ ...w, entries: both.map((e) => ({ ...e, sets: e.sets.map((x) => ({ ...x, done: false })) })) });
  renderAt(`#/workout/${w.id}`);
  const [inKg, inLb] = await screen.findAllByRole('region', { name: 'Bench' });
  expect(await within(inKg!).findByText('Last: 60×8')).toBeInTheDocument();
  expect(await within(inLb!).findByText('Last: 135×8')).toBeInTheDocument();
});
test('a note still being typed is kept when the screen is left by a swipe', async () => {
  window.history.replaceState(null, '', '#/workouts');
  const w = await start();
  const view = renderAt('#/workouts');
  await user.click(await screen.findByRole('link', { name: 'Resume Upper A' }));
  const b = within(await exerciseRegion('Raise'));
  await user.type(b.getByLabelText('Note'), 'seat 4');
  act(() => window.history.back()); // the box is never left: the whole screen goes
  await screen.findByRole('heading', { name: 'Workouts' });
  await waitFor(async () => expect((await db.exercises.get(raise.id))!.note).toBe('seat 4'));
  expect((await db.exercises.get(bench.id))!.note).toBe('elbows in');
  expect(w.id).toBeTruthy();
  view.unmount();
});
test("a digit typed and deleted on a ticked set doesn't become its reps", async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  const reps = b.getByLabelText('Set 1 reps');
  await user.clear(reps);
  await user.type(reps, '1');
  await user.clear(reps);
  await user.tab();
  expect(reps).toHaveValue('8');
  await waitFor(async () => expect((await stored(w.id)).entries[0]!.sets[0]).toMatchObject({ reps: 8, done: true }));
});
test('a two-minute plank is 120, not 12', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.type(b.getByLabelText('Set 1 reps'), '120');
  await user.tab();
  expect(b.getByLabelText('Set 1 reps')).toHaveValue('120');
  await waitFor(async () => expect((await stored(w.id)).entries[0]!.sets[0]!.reps).toBe(120));
});
test('the time that counts is when Finish was tapped, however late the question is answered', async () => {
  await history();
  const run = async (tapped: string, answer: string) => {
    const w = await start('2026-11-23T18:00:00Z');
    const view = renderAt(`#/workout/${w.id}`);
    const b = within(await exerciseRegion('Bench'));
    vi.setSystemTime(new Date('2026-11-23T18:45:00Z'));
    await user.click(b.getByRole('button', { name: 'Done set 1' }));
    vi.setSystemTime(new Date(tapped));
    const question = await tapFinish();
    vi.setSystemTime(new Date('2026-11-24T08:30:00Z')); // the phone was put away unanswered
    await user.click(within(question).getByRole('button', { name: answer }));
    const title = (await screen.findByRole('heading', { name: /done/ })).textContent;
    view.unmount();
    return title;
  };
  expect(await run('2026-11-23T18:50:00Z', 'Finish')).toBe('Upper A · done · 50 min');
  expect(await run('2026-11-23T19:55:00Z', 'Finish at 19:55 · 1 h 55 min')).toBe('Upper A · done · 1 h 55 min');
});
// On an iPhone a tap on a button doesn't leave the box being typed in: fireEvent.click, unlike user.click, doesn't either.
test('a set ticked while its reps box is still open keeps the reps it was ticked with', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  const reps = b.getByLabelText('Set 1 reps');
  await user.type(reps, '8');
  fireEvent.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.clear(reps);
  await user.tab();
  expect(reps).toHaveValue('8');
  await waitFor(async () => expect((await stored(w.id)).entries[0]!.sets[0]).toMatchObject({ reps: 8, done: true }));
});
test('an emptied reps box that is still open counts as empty when the set is ticked', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  const reps = b.getByLabelText('Set 1 reps');
  await user.type(reps, '1');
  await user.clear(reps);
  fireEvent.click(b.getByRole('button', { name: 'Done set 1' }));
  expect(b.getByRole('button', { name: 'Done set 1' })).toHaveAttribute('aria-pressed', 'false');
  expect(b.getByRole('alert')).toHaveTextContent('Add the reps first.');
});
test('Finish tapped while an emptied reps box is still open records the reps the set had', async () => {
  await history();
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  const reps = b.getByLabelText('Set 1 reps');
  await user.clear(reps);
  await user.type(reps, '1');
  await user.clear(reps);
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Finish' }));
  await screen.findByRole('heading', { name: /done/ });
  expect((await stored(w.id)).entries[0]!.sets[0]).toMatchObject({ reps: 8, done: true });
});
test('Finish asks first, saying what will be recorded, and Keep going changes nothing', async () => {
  await history();
  const w = await start('2026-11-23T18:00:00Z');
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await user.click(b.getByRole('button', { name: 'Done set 2' }));
  vi.setSystemTime(new Date('2026-11-23T18:32:00Z'));
  const question = await tapFinish();
  expect(question).toHaveAccessibleName('Finish Upper A?');
  expect(question).toHaveTextContent('2 of 5 sets ticked · 32 min');
  expect(question).toHaveTextContent("The 3 you didn't tick won't be saved.");
  expect(buttonsOf(question)).toEqual(['Finish', 'Keep going']); // the harmless one last, where Finish was tapped
  await user.click(within(question).getByRole('button', { name: 'Keep going' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(b.getByRole('button', { name: 'Done set 3' })).toBeInTheDocument();
  expect((await stored(w.id)).finishedAt).toBeUndefined();
});
test('the question says what is left out only if something is', async () => {
  const w = await start();
  await saveWorkout({ ...w, entries: [w.entries[1]!] }); // Raise, two sets
  renderAt(`#/workout/${w.id}`);
  const r = within(await exerciseRegion('Raise'));
  const tick = async (n: number) => {
    await user.type(r.getByLabelText(`Set ${n} reps`), '12');
    await user.click(r.getByRole('button', { name: `Done set ${n}` }));
  };
  await tick(1);
  let question = await tapFinish();
  expect(question).toHaveTextContent("1 of 2 sets ticked · 0 minThe one you didn't tick won't be saved.");
  await user.click(within(question).getByRole('button', { name: 'Keep going' }));
  await tick(2);
  question = await tapFinish();
  expect(question).toHaveTextContent('All 2 sets ticked · 0 min');
  expect(question).not.toHaveTextContent(/won't be saved/);
});

/** Bench set 1 ticked at 18:00 and Finish tapped by mistake ten minutes later. Gives the workout as it was. */
async function finishedByMistake() {
  await history();
  const w = await start('2026-11-23T18:00:00Z');
  renderAt(`#/workout/${w.id}`);
  const b = within(await exerciseRegion('Bench'));
  await user.click(b.getByRole('button', { name: 'Done set 1' }));
  await waitFor(async () => expect((await stored(w.id)).entries[0]!.sets[0]!.done).toBe(true));
  const before = await stored(w.id);
  vi.setSystemTime(new Date('2026-11-23T18:10:00Z'));
  await finishWith('Finish');
  await screen.findByRole('heading', { name: 'Upper A · done · 10 min' });
  expect((await stored(w.id)).entries).toHaveLength(1); // Raise wasn't started
  return before;
}
test('a workout finished by mistake resumes from its recap, with everything as it was', async () => {
  const before = await finishedByMistake();
  await user.click(screen.getByRole('button', { name: 'Resume workout' }));
  await waitFor(() => expect(window.location.hash).toBe(`#/workout/${before.id}`));
  const b = within(await exerciseRegion('Bench'));
  expect(b.getByRole('button', { name: 'Done set 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(b.getByRole('button', { name: 'Done set 3' })).toHaveAttribute('aria-pressed', 'false');
  expect(await exerciseRegion('Raise')).toBeInTheDocument();
  expect(screen.getByLabelText('Elapsed time')).toHaveTextContent('10:00');
  expect({ ...(await stored(before.id)), updatedAt: '' }).toEqual({ ...before, updatedAt: '' });
});
test('it also resumes from the finished workout, keeping what was corrected there', async () => {
  const before = await finishedByMistake();
  await user.click(screen.getByRole('link', { name: 'Back' }));
  await waitFor(() => expect(window.location.hash).toBe(`#/workout/${before.id}`));
  const b = within(await exerciseRegion('Bench'));
  await user.clear(b.getByLabelText('Set 1 reps'));
  await user.type(b.getByLabelText('Set 1 reps'), '9');
  await user.click(await screen.findByRole('button', { name: 'Resume workout' }));
  expect(await exerciseRegion('Raise')).toBeInTheDocument();
  expect(screen.getByLabelText('Elapsed time')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Resume workout' })).toBeNull();
  await waitFor(async () => expect((await stored(before.id)).finishedAt).toBeUndefined());
  expect((await stored(before.id)).entries[0]!.sets.map((x) => [x.reps, x.done])).toEqual([[9, true], [7, false], [7, false]]);
});
test('Resume is only offered for three hours after Finish', async () => {
  const { id } = await finishedByMistake();
  const offered = async (time: string, screenPath: string) => {
    vi.setSystemTime(new Date(time));
    const view = renderAt(`#/workout/${id}${screenPath}`);
    await screen.findAllByRole('heading', { name: /Upper A/ });
    await new Promise((r) => setTimeout(r, 50));
    const shown = view.queryByRole('button', { name: 'Resume workout' }) !== null;
    view.unmount();
    return shown;
  };
  cleanup();
  expect(await offered('2026-11-23T21:09:00Z', '')).toBe(true);
  expect(await offered('2026-11-23T21:09:00Z', '/recap')).toBe(true);
  expect(await offered('2026-11-23T21:11:00Z', '')).toBe(false);
  expect(await offered('2026-11-23T21:11:00Z', '/recap')).toBe(false);
});
test('Resume is not offered while another workout is in progress', async () => {
  const { id } = await finishedByMistake();
  cleanup();
  await startWorkout({ date: '2026-11-23' });
  for (const path of ['', '/recap']) {
    const view = renderAt(`#/workout/${id}${path}`);
    await screen.findAllByRole('heading', { name: /Upper A/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(view.queryByRole('button', { name: 'Resume workout' })).toBeNull();
    view.unmount();
  }
});
test('a finished workout shows its date above the exercises', async () => {
  await history();
  const [done] = await db.workouts.toArray();
  renderAt(`#/workout/${done!.id}`);
  const region = await exerciseRegion('Bench');
  expect(screen.getByLabelText('Date').compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
test('moving a finished workout to another day moves its last tick along, so a resumed one still ends right', async () => {
  const before = await finishedByMistake();
  cleanup();
  renderAt(`#/workout/${before.id}`);
  await exerciseRegion('Bench');
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-21' } });
  await waitFor(async () => expect((await stored(before.id)).startedAt).toBe('2026-11-21T18:00:00.000Z'));
  expect((await stored(before.id)).lastTickAt!.slice(0, 16)).toBe('2026-11-21T18:00');
});

/** A finished Upper A started at 18:00 on 23 Nov that lasted `minutes`. */
async function lasting(minutes: number, past = false) {
  const w = await start('2026-11-23T18:00:00Z');
  const set = { ...w.entries[0]!.sets[0]!, weight: 25, reps: 8, done: true };
  await saveWorkout({ ...w, ...(past ? { past: true } : {}), entries: [{ ...w.entries[0]!, sets: [set] }] });
  await finishWorkout(w.id, new Date(Date.parse(w.startedAt) + minutes * 60_000).toISOString());
  return w.id;
}
async function durationBoxes(id: string) {
  renderAt(`#/workout/${id}`);
  const group = within(await screen.findByRole('group', { name: 'Duration' }));
  return { hours: group.getByLabelText('Hours'), minutes: group.getByLabelText('Minutes') };
}
const endOfStored = async (id: string) => (await stored(id)).finishedAt;

test('the length of a finished workout can be corrected in hours and minutes, as on a watch', async () => {
  const id = await lasting(14 * 60 + 30); // Finish forgotten until the next morning
  const { hours, minutes } = await durationBoxes(id);
  expect([hours, minutes].map((b) => (b as HTMLInputElement).value)).toEqual(['14', '30']);
  await user.clear(hours);
  await user.type(hours, '1');
  await user.clear(minutes);
  await user.type(minutes, '12');
  await user.tab();
  await waitFor(async () => expect(await endOfStored(id)).toBe('2026-11-23T19:12:00.000Z'));
  expect((await stored(id)).startedAt).toBe('2026-11-23T18:00:00.000Z');
  cleanup();
  renderAt('#/workouts');
  expect(await screen.findByRole('link', { name: 'Mon 23 Nov · Upper A · 1 h 12 min' })).toBeInTheDocument();
});
test('minutes can be typed alone: 72 is 1 h 12 min, once the box is left', async () => {
  const id = await lasting(45);
  const { hours, minutes } = await durationBoxes(id);
  await user.clear(minutes);
  await user.type(minutes, '72');
  expect(hours).toHaveValue('0'); // nothing moves while typing
  await waitFor(async () => expect(await endOfStored(id)).toBe('2026-11-23T19:12:00.000Z'));
  await user.type(minutes, '{Backspace}');
  await waitFor(async () => expect(await endOfStored(id)).toBe('2026-11-23T18:07:00.000Z')); // 7, not 1 h 7
  await user.type(minutes, '5');
  await user.tab();
  expect(hours).toHaveValue('1');
  expect(minutes).toHaveValue('15');
});
test('a workout logged afterwards has no length until one is typed', async () => {
  const id = await lasting(0, true);
  const { hours, minutes } = await durationBoxes(id);
  expect(hours).toHaveValue('');
  expect(minutes).toHaveValue('');
  await user.type(hours, '1');
  await user.type(minutes, '5');
  cleanup();
  renderAt(`#/workout/${id}/recap`);
  expect(await screen.findByRole('heading', { name: 'Upper A · done · 1 h 5 min' })).toBeInTheDocument();
});
test("a length over a day or not a number isn't saved, and leaving the box brings the old one back", async () => {
  const id = await lasting(45);
  const before = await endOfStored(id);
  const { hours, minutes } = await durationBoxes(id);
  await user.type(hours, '99'); // 099 h
  expect(hours).toHaveAttribute('aria-invalid', 'true');
  await user.tab();
  await user.tab();
  expect([hours, minutes].map((b) => (b as HTMLInputElement).value)).toEqual(['0', '45']);
  await user.type(minutes, 'x');
  expect(minutes).toHaveAttribute('aria-invalid', 'true');
  await new Promise((r) => setTimeout(r, 50));
  expect(await endOfStored(id)).toBe(before);
});
test('emptying both boxes takes the length away', async () => {
  const id = await lasting(45);
  const { hours, minutes } = await durationBoxes(id);
  await user.clear(hours);
  await user.clear(minutes);
  await user.tab();
  expect(hours).toHaveValue('');
  await waitFor(async () => expect(await endOfStored(id)).toBe('2026-11-23T18:00:00.000Z'));
});
test('a workout in progress has a clock, not a length to type', async () => {
  const w = await start();
  renderAt(`#/workout/${w.id}`);
  await exerciseRegion('Bench');
  expect(screen.queryByRole('group', { name: 'Duration' })).toBeNull();
});
test("Resume is kept away from the duration boxes, where a tap to close the keyboard would hit it", async () => {
  const { id } = await finishedByMistake();
  cleanup();
  renderAt(`#/workout/${id}`);
  const resume = await screen.findByRole('button', { name: 'Resume workout' });
  const lastExerciseButton = screen.getByRole('button', { name: '+ Add exercise' });
  expect(lastExerciseButton.compareDocumentPosition(resume) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
