import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  deleteEntry,
  deleteMeal,
  getMealView,
  pastMealNames,
  renameMeal,
  setMealTime,
  updateEntryAmount,
} from '../../db/log';
import { findTemplate, saveMealAsTemplate } from '../../db/templates';
import type { LogEntry, Meal, MealTemplate } from '../../db/types';
import { localDate } from '../../domain/dates';
import { formatNutrient, parseAmount } from '../../domain/nutrients';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Field, Screen } from '../components/ui';
import { describeAmount, formatNumber, formatWhole } from '../format';
import { btnDanger, btnDone, btnPrimary, btnSecondary, card, errorText, input, row } from '../styles';
import { useSave } from '../useSave';
import { useSaveOnLeave } from '../useSaveOnLeave';

function unitLabel(unit: string): string {
  if (unit === 'g' || unit === 'ml') return unit;
  if (unit === 'portion') return 'portions';
  return `× ${unit}`;
}

/** Shown under an entry when it is tapped: change the amount, or delete it. */
function EntryEditor({ entry, mealId, onDone }: { entry: LogEntry; mealId: string; onDone: () => void }) {
  const [value, setValue] = useState(formatNumber(entry.amount));
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isQuick = entry.unit === 'quick';

  async function save() {
    const amount = parseAmount(value);
    if (amount === null) {
      setError('Enter an amount');
      return;
    }
    try {
      await updateEntryAmount(entry.id, amount, entry.unit);
    } catch {
      setError('Could not save. Try again.');
      return;
    }
    onDone();
  }

  return (
    <div className="space-y-3 bg-raised/40 px-4 py-3">
      {!isQuick && (
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Amount">
              <input
                className={input}
                inputMode="decimal"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError('');
                }}
              />
            </Field>
          </div>
          <span className="pb-2.5 text-muted">{unitLabel(entry.unit)}</span>
        </div>
      )}
      {error && <p role="alert" className={errorText}>{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        {isQuick ? (
          <Link to={`/meal/${mealId}/quick?entry=${entry.id}`} className={btnSecondary}>
            Edit numbers
          </Link>
        ) : (
          <button type="button" className={btnPrimary} onClick={() => void save()}>
            Save amount
          </button>
        )}
        <button
          type="button"
          className={btnDanger}
          onClick={() => setConfirmDelete(true)}
        >
          Delete entry
        </button>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete “${entry.nameSnapshot}”?`}
          confirmLabel="Delete"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            void deleteEntry(entry.id);
            setConfirmDelete(false);
            onDone();
          }}
        />
      )}
    </div>
  );
}

function MealNameBox({ meal }: { meal: Meal }) {
  const { typed, left } = useSaveOnLeave((name) => void renameMeal(meal.id, name)); // an empty name is ignored
  return (
    <input
      className={input}
      defaultValue={meal.name}
      list="past-meal-names"
      enterKeyHint="done"
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      onChange={(e) => typed(e.target.value)}
      onBlur={(e) => {
        if (e.target.value.trim() === '') e.target.value = meal.name;
        left();
      }}
    />
  );
}

export function MealScreen() {
  const { mealId = '' } = useParams();
  const navigate = useNavigate();
  const view = useLiveQuery(async () => (await getMealView(mealId)) ?? null, [mealId]);
  const pastNames = useLiveQuery(() => pastMealNames(), []) ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState('');
  const [templateError, setTemplateError] = useState('');
  const [replacing, setReplacing] = useState<MealTemplate | null>(null);
  const { busy: savingTemplate, run: runSaveTemplate } = useSave(setTemplateError);

  if (view === undefined) return <Screen title="" />;
  if (view === null) return <Navigate to="/" replace />;

  const { meal, entries, totals } = view;
  const dayPath = `/day/${meal.date}`;

  /** Saves the meal for repeating. If its name is taken, asks first and then replaces that one. */
  function saveTemplate(replace?: MealTemplate) {
    setTemplateError('');
    return runSaveTemplate(async () => {
      const name = templateName?.trim() || meal.name;
      const taken = replace ? undefined : await findTemplate(name);
      if (taken) return setReplacing(taken);
      const saved = await saveMealAsTemplate(meal.id, name, replace?.id);
      setTemplateName(null);
      setSavedNote(`Saved as “${saved.name}”. Find it under Log food → Repeat a saved meal.`);
    });
  }

  return (
    <Screen
      title={meal.name}
      back={dayPath}
      footer={
        <button type="button" className={`${btnDone} w-full`} onClick={() => navigate(meal.date === localDate(new Date()) ? '/' : dayPath)}>
          Done
        </button>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-3">
        <Field label="Meal name">
          <MealNameBox key={meal.id} meal={meal} />
        </Field>
        <Field label="Time">
          {/*
            iPhone Safari draws the time inside a native box it won't centre. The time shown is
            ours; the real time input lies invisibly on top, so a tap still opens the picker.
          */}
          <div className="relative rounded-xl focus-within:ring-2 focus-within:ring-accent">
            <div aria-hidden="true" className={`${input} flex items-center justify-center tabular-nums`}>
              {meal.time}
            </div>
            <input
              type="time"
              aria-label="Time"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              value={meal.time}
              onChange={(e) => void setMealTime(meal.id, e.target.value)}
            />
          </div>
        </Field>
        <datalist id="past-meal-names">
          {pastNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>

      <section className={`${card} overflow-hidden`}>
        {entries.length === 0 ? (
          <p className="p-4 text-muted">No foods in this meal yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((entry) => {
              const amount = describeAmount(entry.amount, entry.unit);
              const open = editing === entry.id;
              return (
                <li key={entry.id}>
                  <button type="button" className={row} aria-expanded={open} onClick={() => setEditing(open ? null : entry.id)}>
                    <span>
                      <span className="block">{entry.nameSnapshot}</span>
                      {amount && <span className="block text-sm text-muted">{amount}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {`${formatNutrient('kcal', entry.nutrientsSnapshot.kcal)} kcal`}
                    </span>
                  </button>
                  {open && <EntryEditor entry={entry} mealId={meal.id} onDone={() => setEditing(null)} />}
                </li>
              );
            })}
          </ul>
        )}
        <p className="border-t border-line bg-raised/40 px-4 py-2 text-sm tabular-nums text-muted">
          {`Total ${formatNutrient('kcal', totals.kcal ?? 0)} kcal · P ${formatWhole(totals.protein ?? 0)} g · C ${formatWhole(totals.carbs ?? 0)} g · F ${formatWhole(totals.fat ?? 0)} g`}
        </p>
      </section>

      <Link to={`/meal/${meal.id}/add`} className={`${btnPrimary} w-full`}>
        Add food
      </Link>

      {templateName === null ? (
        <button type="button" className={`${btnSecondary} w-full`} onClick={() => setTemplateName(meal.name)}>
          Save as saved meal
        </button>
      ) : (
        <section className={`${card} space-y-3 p-4`}>
          <Field label="Saved meal name">
            <input className={input} value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
          </Field>
          {templateError && <p role="alert" className={errorText}>{templateError}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btnSecondary} onClick={() => setTemplateName(null)}>
              Cancel
            </button>
            <button type="button" className={btnPrimary} disabled={savingTemplate} onClick={() => void saveTemplate()}>
              Save
            </button>
          </div>
        </section>
      )}
      {savedNote && <p role="status" className="text-sm text-good">{savedNote}</p>}

      <button type="button" className={`${btnDanger} w-full`} onClick={() => setConfirmDelete(true)}>
        Delete meal
      </button>

      {replacing && (
        <ConfirmDialog
          title={`Replace “${replacing.name}”?`}
          message="You already have a saved meal with this name. This meal's foods take its place."
          confirmLabel="Replace"
          onCancel={() => setReplacing(null)}
          onConfirm={() => {
            void saveTemplate(replacing);
            setReplacing(null);
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete “${meal.name}”?`}
          message={entries.length > 0 ? 'Its foods are removed from this day too.' : undefined}
          confirmLabel="Delete"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            void deleteMeal(meal.id).then(() => navigate(dayPath, { replace: true }));
          }}
        />
      )}
    </Screen>
  );
}
