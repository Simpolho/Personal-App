import { useState } from 'react';
import { smallBox } from '../styles';

type Typed = { hours: string; minutes: string };

/** What the boxes say, in minutes; an empty box is 0. Null when it isn't a length of up to a day. */
function toMinutes({ hours, minutes }: Typed): number | null {
  if (![hours, minutes].every((text) => /^\d*$/.test(text.trim()))) return null;
  const total = Number(hours) * 60 + Number(minutes);
  return total <= 24 * 60 ? total : null;
}

/**
 * A length as hours and minutes, which is how a watch shows it. Every valid length is saved as it's
 * typed. The boxes keep what is typed until they are left, and then show it the usual way: 72
 * minutes become 1 h 12 min. Something that isn't a length counts as the one from before typing.
 */
export function DurationBox({ minutes, onChange }: { minutes: number | null; onChange: (minutes: number) => void }) {
  const [typed, setTyped] = useState<(Typed & { before: number }) | null>(null);
  const saved: Typed =
    minutes === null ? { hours: '', minutes: '' } : { hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) };
  const shown = typed ?? saved;
  const invalid = typed !== null && toMinutes(typed) === null;
  const box = (part: keyof Typed, label: string) => (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      inputMode="numeric"
      placeholder="–"
      className={`${smallBox} flex-1 ${invalid ? 'ring-2 ring-danger focus:ring-danger' : ''}`}
      value={shown[part]}
      onChange={(e) => {
        const next = { before: minutes ?? 0, ...shown, [part]: e.target.value };
        setTyped(next);
        const total = toMinutes(next) ?? next.before;
        if (total !== (minutes ?? 0)) onChange(total);
      }}
    />
  );
  return (
    <div
      role="group"
      aria-label="Duration"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setTyped(null);
      }}
    >
      <span className="mb-1 block text-sm font-medium text-muted">Duration</span>
      <div className="flex items-center gap-1.5 text-sm text-muted">
        {box('hours', 'Hours')}
        <span>h</span>
        {box('minutes', 'Minutes')}
        <span>min</span>
      </div>
    </div>
  );
}
