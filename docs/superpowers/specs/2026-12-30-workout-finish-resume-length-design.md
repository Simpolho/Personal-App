# Finishing, resuming and timing a workout

**Why.** Finish was tapped by mistake more than once, and there was no way back. Once it was forgotten,
so the workout "took" hours. The training is also timed on a watch, which has the true length.

## What it does

**Finish asks first.** Every time, with what is about to be recorded:

```
Finish Upper A?
13 of 16 sets ticked · 1 h 2 min
The 3 you didn't tick won't be saved.
[ Finish ]
[ Keep going ]
```

- The buttons are one under the other, and "Keep going" lies where Finish was just tapped: tapping
  twice finishes nothing. The same goes for "Discard this workout?" when nothing is ticked.
- One to three hours after the last tick there are two ways to finish, each with the length it gives:
  at the last ticked set, or when Finish was tapped. After three hours only the first.
- The time that counts is when Finish was tapped, however late the question is answered.

**Resume workout** is on the recap and at the end of the finished workout, for three hours after
Finish, unless another workout is in progress. (Not under the duration boxes: a tap there to close the
keyboard would hit it.) The clock goes on from the original start. The sets Finish left out
come back in their places; anything corrected on the finished workout since then stays corrected.

**Duration** sits next to the date, now at the top of a finished workout: hours and minutes, as on the
watch. The start stays and the end moves. Minutes may be typed alone (72 becomes 1 h 12 min). It works
for workouts logged afterwards too, which have no length until one is typed. Lengths read
"1 h 12 min" everywhere.

## Approaches

- **Resume from what Finish left out** (chosen). Finish keeps a copy of the entries when it leaves
  anything out. One optional field, nothing else in the app has to know about it.
- *Keep unticked sets in finished workouts and ignore them everywhere.* Every reader (recap, history,
  last time, backups) would have to know, for a case that lasts minutes.
- *Rebuild the unticked sets from the routine.* Loses exercises swapped or added during the workout.
- *Resume without a time limit.* Old workouts can already be corrected, and one tap by mistake would
  put a workout from weeks ago in progress and block starting today's.
- *Start and end times instead of a length.* The watch shows a length, so that is what gets typed.

## Data

`Workout.beforeFinish?: { at: string; entries?: WorkoutEntry[] }`: when Finish was tapped, and the
entries as they were if any set was left out. Resume removes it. Older workouts don't have it, so they
don't offer Resume. No database version change; older backups import as before.
