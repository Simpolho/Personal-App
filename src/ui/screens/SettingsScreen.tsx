import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, useEffect, useState, type ChangeEvent } from 'react';
import { exportAll, importAll, ImportError, setLastExportAt } from '../../db/backup';
import { db } from '../../db/db';
import { getTargetSetsFor, setTargets } from '../../db/targets';
import { getWaterSettings, setWaterSettings, type WaterSettings } from '../../db/water';
import { INSA_SOURCE, OFF_SOURCE, USDA_SOURCE } from '../../data/credits';
import { exportFileName } from '../../domain/backup';
import { formatDayLabel, localDate } from '../../domain/dates';
import { parseAmount } from '../../domain/nutrients';
import { TARGET_KEYS, type TargetKey, type TargetSets, type TargetValues } from '../../domain/targets';
import { canShareFile, downloadFile, readText, shareFile } from '../../pwa/saveFile';
import { isStandalone, requestPersistence, storageStatus } from '../../pwa/storage';
import { Field, Screen } from '../components/ui';
import { formatNumber } from '../format';
import { NUTRIENT_LABELS } from '../labels';
import { btnPrimary, btnSecondary, card, errorText, input, sectionTitle } from '../styles';
import { useSave } from '../useSave';
import { useToday } from '../useToday';

const okText = 'text-sm font-medium text-good';

type Column = 'main' | 'rest';
const COLUMNS: { id: Column; heading: string; suffix: string }[] = [
  { id: 'main', heading: 'Training day', suffix: 'training day' },
  { id: 'rest', heading: 'Rest day', suffix: 'rest day' },
];

type TargetText = Record<Column, Record<TargetKey, string>>;

function targetText(sets: TargetSets | null): TargetText {
  const text = { main: {}, rest: {} } as TargetText;
  for (const { id } of COLUMNS) {
    for (const key of TARGET_KEYS) {
      const value = sets?.[id][key];
      text[id][key] = value === undefined ? '' : formatNumber(value);
    }
  }
  return text;
}

function TargetsForm({ current, today }: { current: TargetSets | null; today: string }) {
  const [values, setValues] = useState(() => targetText(current));
  const saved = JSON.stringify(current);
  const [shown, setShown] = useState(saved);
  // Targets changed elsewhere (restoring a backup) replace what the boxes show, so Save can't put
  // the old ones back, or turn the restored ones off.
  if (saved !== shown) {
    setShown(saved);
    setValues(targetText(current));
  }
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const { busy, run } = useSave((text) => setNote({ ok: false, text }));

  async function save() {
    const sets: Record<Column, TargetValues> = { main: {}, rest: {} };
    for (const { id, suffix } of COLUMNS) {
      for (const key of TARGET_KEYS) {
        if (values[id][key].trim() === '') continue; // blank = not set
        const value = parseAmount(values[id][key]);
        if (value === null) return setNote({ ok: false, text: `${NUTRIENT_LABELS[key]}, ${suffix}: enter a number` });
        sets[id][key] = value;
      }
    }
    await run(async () => {
      await setTargets(today, sets.main, sets.rest);
      const any = Object.keys(sets.main).length > 0 || Object.keys(sets.rest).length > 0;
      setNote({ ok: true, text: any ? 'Targets saved. Earlier days keep the targets they had.' : 'Targets turned off from today.' });
    });
  }

  return (
    <section className="space-y-2">
      <h2 className={sectionTitle}>Targets</h2>
      <div className={`${card} space-y-3 p-4`}>
        <p className="text-sm text-muted">Daily targets. Each one is optional; leave a box empty for no target.</p>
        <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-x-3 gap-y-2">
          <span />
          {COLUMNS.map(({ id, heading }) => (
            <span key={id} className="text-sm font-medium text-muted">
              {heading}
            </span>
          ))}
          {TARGET_KEYS.map((key) => (
            <Fragment key={key}>
              <span className="text-sm font-medium text-muted">{NUTRIENT_LABELS[key]}</span>
              {COLUMNS.map(({ id, suffix }) => (
                <input
                  key={id}
                  aria-label={`${NUTRIENT_LABELS[key]}, ${suffix}`}
                  className={input}
                  inputMode="decimal"
                  value={values[id][key]}
                  onChange={(e) => {
                    setValues({ ...values, [id]: { ...values[id], [key]: e.target.value } });
                    setNote(null);
                  }}
                />
              ))}
            </Fragment>
          ))}
        </div>
        {note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? okText : errorText}>{note.text}</p>}
        <button type="button" className={`${btnPrimary} w-full`} disabled={busy} onClick={() => void save()}>
          Save — applies from today
        </button>
      </div>
    </section>
  );
}

const WATER_FIELDS: { key: keyof WaterSettings; label: string }[] = [
  { key: 'targetMl', label: 'Daily water target (ml)' },
  { key: 'smallMl', label: 'Small water button (ml)' },
  { key: 'largeMl', label: 'Large water button (ml)' },
];

const waterText = (s: WaterSettings): Record<keyof WaterSettings, string> => ({
  targetMl: String(s.targetMl),
  smallMl: String(s.smallMl),
  largeMl: String(s.largeMl),
});

function WaterForm({ current }: { current: WaterSettings }) {
  const [values, setValues] = useState(() => waterText(current));
  const [shown, setShown] = useState(current);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const { busy, run } = useSave((text) => setNote({ ok: false, text }));
  // Settings changed elsewhere (restoring a backup) replace what the boxes show, so an old value
  // can't be saved back over the restored one.
  if (WATER_FIELDS.some(({ key }) => current[key] !== shown[key])) {
    setShown(current);
    setValues(waterText(current));
  }

  async function save() {
    const next = { ...current };
    for (const { key, label } of WATER_FIELDS) {
      const value = parseAmount(values[key]);
      if (value === null || Math.round(value) <= 0) return setNote({ ok: false, text: `${label}: enter a number` });
      next[key] = Math.round(value);
    }
    await run(async () => {
      await setWaterSettings(next);
      setNote({ ok: true, text: 'Water settings saved.' });
    });
  }

  return (
    <section className="space-y-2">
      <h2 className={sectionTitle}>Water</h2>
      <div className={`${card} space-y-3 p-4`}>
        <div className="grid grid-cols-2 items-end gap-3">
          {WATER_FIELDS.map(({ key, label }) => (
            <div key={key} className={key === 'targetMl' ? 'col-span-2' : undefined}>
              <Field label={label}>
                <input
                  className={input}
                  inputMode="numeric"
                  value={values[key]}
                  onChange={(e) => {
                    setValues({ ...values, [key]: e.target.value });
                    setNote(null);
                  }}
                />
              </Field>
            </div>
          ))}
        </div>
        {note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? okText : errorText}>{note.text}</p>}
        <button type="button" className={`${btnPrimary} w-full`} disabled={busy} onClick={() => void save()}>
          Save water settings
        </button>
      </div>
    </section>
  );
}

function BackupSection() {
  const lastExportAt = useLiveQuery(async () => (await db.settings.get('settings'))?.lastExportAt ?? null, []);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [pending, setPending] = useState<{ file: File; exportedAt: string } | null>(null);

  // The share sheet may only open right after a tap. Building the file takes a moment, so if
  // the phone refuses, the file is kept and a second button shares it straight from its tap.
  async function finish(file: File, exportedAt: string, outcome: 'shared' | 'cancelled' | 'blocked') {
    if (outcome === 'shared') {
      await setLastExportAt(exportedAt);
      setPending(null);
      setNote({ ok: true, text: 'Backup saved. Keep the file somewhere safe, like Files or iCloud Drive.' });
    } else if (outcome === 'cancelled') {
      setPending(null);
      setNote({ ok: false, text: 'Export cancelled. No backup was saved.' });
    } else if (pending) {
      // Refused twice: fall back to a download, which cannot be confirmed.
      downloadFile(file);
      setPending(null);
      setNote({ ok: false, text: 'The file was sent as a download, but the app could not confirm it was saved. Check Files, and export again if it is not there.' });
    } else {
      setPending({ file, exportedAt });
      setNote({ ok: false, text: 'The backup is ready. Tap “Save backup file” to choose where to keep it.' });
    }
  }

  async function exportBackup() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    setPending(null);
    const before = (await db.settings.get('settings'))?.lastExportAt;
    try {
      const data = await exportAll();
      const file = new File([JSON.stringify(data)], exportFileName(new Date()), { type: 'application/json' });
      // exportAll stamps the backup time so the file carries it; here it only counts once the file is known to be saved.
      await setLastExportAt(before);
      if (canShareFile(file)) {
        await finish(file, data.exportedAt, await shareFile(file));
      } else {
        downloadFile(file);
        if (isStandalone()) {
          setNote({ ok: false, text: 'The file was sent as a download, but the app could not confirm it was saved. Check Files, and export again if it is not there.' });
        } else {
          await setLastExportAt(data.exportedAt);
          setNote({ ok: true, text: 'Backup saved to your downloads.' });
        }
      }
    } catch {
      await setLastExportAt(before).catch(() => {});
      setNote({ ok: false, text: 'Export failed. Nothing was saved.' });
    } finally {
      setBusy(false);
    }
  }

  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same file can be picked again
    if (!file) return;
    setNote(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readText(file));
      } catch {
        throw new ImportError('Not a backup file from this app');
      }
      const { added, updated, skipped } = await importAll(parsed);
      setNote({ ok: true, text: `Imported: ${added} added, ${updated} updated, ${skipped} unchanged` });
    } catch (error) {
      setNote({ ok: false, text: error instanceof ImportError ? error.message : 'Import failed. Nothing was changed.' });
    }
  }

  return (
    <section className="space-y-2">
      <h2 className={sectionTitle}>Backup</h2>
      <div className={`${card} space-y-3 p-4`}>
        <p className="text-sm text-muted">
          {lastExportAt ? `Last backup: ${formatDayLabel(localDate(new Date(lastExportAt)))}.` : 'No backup yet.'} Everything is stored only on
          this phone, so export a backup now and then.
        </p>
        <button type="button" className={`${btnPrimary} w-full`} disabled={busy} onClick={() => void exportBackup()}>
          Export backup
        </button>
        {pending && (
          <button
            type="button"
            className={`${btnPrimary} w-full`}
            onClick={() => void shareFile(pending.file).then((outcome) => finish(pending.file, pending.exportedAt, outcome))}
          >
            Save backup file
          </button>
        )}
        <label className={`${btnSecondary} w-full cursor-pointer`}>
          Import backup
          <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => void importBackup(e)} />
        </label>
        {note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? okText : errorText}>{note.text}</p>}
      </div>
    </section>
  );
}

function StorageSection() {
  const [status, setStatus] = useState<{ persisted: boolean; usedMB: number | null } | null>(null);
  const standalone = isStandalone();

  useEffect(() => {
    let cancelled = false;
    void requestPersistence()
      .then(() => storageStatus())
      .then((s) => {
        if (!cancelled) setStatus(s);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="space-y-2">
      <h2 className={sectionTitle}>Storage</h2>
      <div className={`${card} space-y-3 p-4`}>
        <p className="font-medium">
          {status
            ? `Saved permanently: ${status.persisted ? 'yes' : 'no'}${status.usedMB !== null ? ` · ${status.usedMB} MB used` : ''}`
            : 'Checking storage…'}
        </p>
        {!standalone && (
          <p className="text-sm text-muted">
            Open in Safari, tap Share, then Add to Home Screen. Your data is only kept safely when you use the app from the Home Screen icon.
          </p>
        )}
      </div>
    </section>
  );
}

export function SettingsScreen() {
  const today = useToday();
  const current = useLiveQuery(() => getTargetSetsFor(today), [today]);
  const water = useLiveQuery(() => getWaterSettings(), []);

  return (
    <Screen title="Settings" back="/">
      {current !== undefined && <TargetsForm current={current} today={today} />}
      {water !== undefined && <WaterForm current={water} />}
      <BackupSection />
      <StorageSection />
      <section className="space-y-2">
        <h2 className={sectionTitle}>Food data</h2>
        <div className={`${card} space-y-2 p-4 text-sm text-muted`}>
          <p>{INSA_SOURCE}</p>
          <p>{USDA_SOURCE}</p>
          <p>{OFF_SOURCE}</p>
        </div>
      </section>
    </Screen>
  );
}
