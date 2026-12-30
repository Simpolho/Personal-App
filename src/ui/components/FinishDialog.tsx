import type { Workout } from '../../db/types';
import { localTime } from '../../domain/dates';
import { endOf, forgottenSince, formatMinutes, minutesBetween } from '../../domain/workouts';
import { btnDanger, btnPrimary, btnSecondary } from '../styles';
import { Question } from './Question';

/**
 * Asked on every Finish: what is about to be recorded and, if that isn't clear, when the workout
 * ended. "Keep going" is the last button, which is where Finish was just tapped: tapping twice
 * finishes (or discards) nothing.
 */
export function FinishDialog({
  workout,
  tappedAt,
  onFinish,
  onDiscard,
  onKeepGoing,
}: {
  workout: Workout;
  /** When Finish was tapped. The answer may come much later. */
  tappedAt: string;
  onFinish: (endedAt: string) => void;
  onDiscard: () => void;
  onKeepGoing: () => void;
}) {
  const sets = workout.entries.flatMap((e) => e.sets);
  const ticked = sets.filter((s) => s.done).length;
  const left = sets.length - ticked;
  const keepGoing = (
    <button type="button" className={btnSecondary} onClick={onKeepGoing}>
      Keep going
    </button>
  );
  if (ticked === 0) {
    return (
      <Question title="Nothing is ticked">
        <p className="text-muted">Discard this workout?</p>
        <div className="grid gap-2">
          <button type="button" className={btnDanger} onClick={onDiscard}>
            Discard workout
          </button>
          {keepGoing}
        </div>
      </Question>
    );
  }

  const end = endOf(workout, tappedAt);
  const gap = (since: string) => formatMinutes(minutesBetween(since, tappedAt)).replaceAll(' ', '\u00a0'); // kept on one line
  const lengthAt = (time: string) => formatMinutes(minutesBetween(workout.startedAt, time));
  const lastTick = forgottenSince(workout, tappedAt) ?? (end === tappedAt || end === workout.startedAt ? null : end);
  const count = left > 0 ? `${ticked} of ${sets.length} sets ticked` : ticked === 1 ? '1 set ticked' : `All ${ticked} sets ticked`;
  return (
    <Question title={`Finish ${workout.name}?`}>
      <div className="space-y-1 text-muted">
        <p>{!lastTick && end === tappedAt ? `${count} · ${lengthAt(end)}` : count}</p>
        {left > 0 && <p>{left === 1 ? "The one you didn't tick won't be saved." : `The ${left} you didn't tick won't be saved.`}</p>}
        {lastTick && <p>{`Your last ticked set was at ${localTime(new Date(lastTick))}, ${gap(lastTick)} before you tapped Finish.`}</p>}
      </div>
      <div className="grid gap-2">
        {lastTick ? (
          [...new Set([lastTick, end])].map((time) => (
            <button key={time} type="button" className={time === lastTick ? btnPrimary : btnSecondary} onClick={() => onFinish(time)}>
              {`Finish at ${localTime(new Date(time))} · ${lengthAt(time)}`}
            </button>
          ))
        ) : (
          <button type="button" className={btnPrimary} onClick={() => onFinish(end)}>
            Finish
          </button>
        )}
        {keepGoing}
      </div>
    </Question>
  );
}
