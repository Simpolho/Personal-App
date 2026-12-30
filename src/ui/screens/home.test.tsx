import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { setLastExportAt } from '../../db/backup';
import { resetDb } from '../../db/db';
import { createMeal, quickAdd } from '../../db/log';
import { addWater, waterTotal } from '../../db/water';
import { logWeight } from '../../db/weight';
import { saveExercise, saveRoutine } from '../../db/workouts';
import { getDayTargets, setTargets } from '../../db/targets';
import { renderAt, user } from '../../test/render';
import { watchForUpdates } from '../../pwa/updates';

beforeEach(async () => {
  await resetDb();
  vi.setSystemTime(new Date('2026-11-23T10:00:00Z'));
});

test('the app opens on Home: today, calories, water, weight and the way to the food log', async () => {
  renderAt('#/');
  expect(await screen.findByRole('heading', { name: 'Mon 23 Nov' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Totals' })).toBeInTheDocument();
  expect(await screen.findByText('0 / 2 L')).toBeInTheDocument();
  expect(await screen.findByText('No weight yet')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Food log' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '+ Log food' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Workouts' })).toHaveAttribute('href', '#/workouts');
});
test('Home shows no calories until the day has been read, instead of a wrong 0', async () => {
  await quickAdd((await createMeal('2026-11-23')).id, 'Lunch', { kcal: 700 });
  renderAt('#/');
  expect(screen.getByRole('region', { name: 'Totals' })).toBeEmptyDOMElement();
  expect(await screen.findByText('700 kcal')).toBeInTheDocument();
});
test('swiping back to Home during a workout stays on Home', async () => {
  const bench = await saveExercise({ name: 'Bench', muscle: 'Chest', unit: 'kg', eachSide: false, note: '' });
  await saveRoutine({ name: 'Upper A', weekdays: [1], items: [{ exerciseId: bench.id, sets: 1, repsMin: 8, repsMax: 8, rpeTarget: '' }] });
  window.history.replaceState(null, '', '#/');
  renderAt('#/');
  await user.click(await screen.findByRole('link', { name: 'Workouts' }));
  await user.click(await screen.findByRole('button', { name: 'Start Upper A' }));
  await screen.findByRole('region', { name: 'Bench' });
  act(() => window.history.back());
  await screen.findByRole('heading', { name: 'Workouts' });
  act(() => window.history.back());
  expect(await screen.findByRole('link', { name: 'Resume workout' })).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 50));
  expect(window.location.hash).toBe('#/');
});
test('water buttons add up, and Undo takes back the last tap', async () => {
  renderAt('#/');
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: '+250 ml' }));
  await user.click(screen.getByRole('button', { name: '+250 ml' }));
  await user.click(screen.getByRole('button', { name: '+500 ml' }));
  expect(await screen.findByText('1 / 2 L')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByText('0.5 / 2 L')).toBeInTheDocument();
  expect(await waterTotal('2026-11-23')).toBe(500);
});
test("yesterday's water doesn't count today", async () => {
  await addWater('2026-11-22', 750);
  renderAt('#/');
  expect(await screen.findByText('0 / 2 L')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});
test('the weight card shows the latest weight, the 7-day average, the weekly change, and the nudge', async () => {
  await logWeight('2026-11-10', 81);
  await logWeight('2026-11-12', 82);
  await logWeight('2026-11-17', 80);
  await logWeight('2026-11-22', 78);
  renderAt('#/');
  expect(await screen.findByText('78.00 kg')).toBeInTheDocument();
  expect(screen.getByText('7-day avg 79.00 kg')).toBeInTheDocument();
  expect(screen.getByText('−2.50 kg/wk')).toBeInTheDocument();
  expect(screen.getByText('Not weighed today')).toBeInTheDocument();
  await logWeight('2026-11-23', 77.5);
  await waitFor(() => expect(screen.queryByText('Not weighed today')).toBeNull());
  expect(await screen.findByText('77.50 kg')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Weight' })).toHaveAttribute('href', '#/weight');
});
test("today's food shows on Home", async () => {
  await quickAdd((await createMeal('2026-11-23')).id, 'Lunch', { kcal: 700 });
  renderAt('#/');
  expect(await screen.findByText('700 kcal')).toBeInTheDocument();
});
test('Food log and + Log food lead where they say', async () => {
  const view = renderAt('#/');
  await user.click(await screen.findByRole('link', { name: 'Food log' }));
  expect(await screen.findByRole('checkbox', { name: 'Day complete' })).toBeInTheDocument();
  view.unmount();
  renderAt('#/');
  await user.click(await screen.findByRole('link', { name: '+ Log food' }));
  expect(await screen.findByRole('button', { name: 'New meal' })).toBeInTheDocument();
});
test('the backup reminder says whether there has ever been a backup', async () => {
  vi.setSystemTime(new Date('2026-10-01T10:00:00Z'));
  await quickAdd((await createMeal('2026-10-01')).id, undefined, { kcal: 1 });
  vi.setSystemTime(new Date('2026-11-23T10:00:00Z'));
  renderAt('#/');
  expect(await screen.findByText('No backup yet — Export now')).toBeInTheDocument();
  await setLastExportAt('2026-11-01T10:00:00.000Z');
  expect(await screen.findByText('Last backup over 14 days ago — Export now')).toBeInTheDocument();
  await setLastExportAt('2026-11-20T10:00:00.000Z');
  await waitFor(() => expect(screen.queryByText(/Export now/)).toBeNull());
});
test('opening the app after midnight shows the new day, with no water yet', async () => {
  vi.setSystemTime(new Date('2026-11-23T22:00:00Z'));
  await addWater('2026-11-23', 500);
  await logWeight('2026-11-23', 78);
  renderAt('#/');
  expect(await screen.findByText('0.5 / 2 L')).toBeInTheDocument();
  vi.setSystemTime(new Date('2026-11-24T08:00:00Z'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await screen.findByRole('heading', { name: 'Tue 24 Nov' })).toBeInTheDocument();
  expect(await screen.findByText('0 / 2 L')).toBeInTheDocument();
  expect(screen.getByText('Not weighed today')).toBeInTheDocument();
});
test('on a planned training day Home starts on Training day, and Rest day switches the targets', async () => {
  await saveRoutine({ name: 'Upper', weekdays: [1], items: [] });
  await setTargets('2026-11-01', { kcal: 2400 }, { kcal: 2000 });
  await quickAdd((await createMeal('2026-11-23')).id, undefined, { kcal: 1000 });
  renderAt('#/');
  expect(await screen.findByText('1000 / 2400 kcal')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Training day' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('radio', { name: 'Rest day' })).toHaveAttribute('aria-checked', 'false');
  await user.click(screen.getByRole('radio', { name: 'Rest day' }));
  expect(await screen.findByText('1000 / 2000 kcal')).toBeInTheDocument();
  expect((await getDayTargets('2026-11-23')).kind).toBe('rest');
});
test('without rest-day targets there is no switch', async () => {
  renderAt('#/');
  expect(await screen.findByText('0 kcal')).toBeInTheDocument();
  expect(screen.queryByRole('radiogroup', { name: 'Kind of day' })).toBeNull();
  await setTargets('2026-11-01', { kcal: 2300 });
  expect(await screen.findByText('0 / 2300 kcal')).toBeInTheDocument();
  expect(screen.queryByRole('radiogroup', { name: 'Kind of day' })).toBeNull();
});
test('when an update arrives while the app is in use, Home offers to restart into it', async () => {
  const workers = Object.assign(new EventTarget(), { controller: {}, register: async () => ({ update: async () => {} }) });
  const reload = vi.fn();
  sessionStorage.clear();
  const stop = watchForUpdates({ workers: workers as unknown as ServiceWorkerContainer, reload });
  renderAt('#/');
  expect(await screen.findByRole('link', { name: 'Food log' })).toBeInTheDocument();
  expect(screen.queryByText('Update ready')).toBeNull();
  document.dispatchEvent(new Event('pointerdown'));
  act(() => void workers.dispatchEvent(new Event('controllerchange')));
  expect(await screen.findByText('Update ready')).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Restart' }));
  expect(reload).toHaveBeenCalledTimes(1);
  stop();
});
