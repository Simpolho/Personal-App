import { bumpTablesGeneration, db } from '../db/db';
import { correctUsdaCopies } from '../db/foods';
import type { TableFood } from '../db/types';
import { parseTableFile, TABLE_FILES, TABLES_VERSION, type TableFile } from './tableFormat';

export { parseTableFile, TABLE_FILES, TABLES_VERSION, type TableFile, type TableFoodRow } from './tableFormat';

/**
 * Loads the bundled food tables into IndexedDB the first time, and again whenever
 * TABLES_VERSION changes. A table file that is not there (404) is skipped. If any file fails to
 * download, the next launch tries again; until then an update keeps the tables that are there, and
 * a first launch uses what did arrive.
 */
export async function ensureTablesLoaded(fetchFn: typeof fetch = fetch): Promise<'loaded' | 'already'> {
  const current = await db.meta.get('tablesVersion');
  if (current?.value === TABLES_VERSION) return 'already';

  const foods: TableFood[] = [];
  let filesRead = 0;
  let failed = false;
  for (const path of TABLE_FILES) {
    try {
      const response = await fetchFn(path);
      if (response.status === 404) continue; // this table is not bundled
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const file = (await response.json()) as TableFile;
      if (file.version !== TABLES_VERSION) throw new Error('A copy from before the last update');
      foods.push(...parseTableFile(file));
      filesRead += 1;
    } catch {
      failed = true; // offline, a broken download or an old copy: try again next launch
    }
  }
  if (filesRead === 0 || (failed && current)) return 'loaded';

  await db.transaction('rw', db.tableFoods, db.meta, db.foods, async () => {
    await db.tableFoods.clear();
    await db.tableFoods.bulkPut(foods);
    await correctUsdaCopies(foods);
    if (!failed) await db.meta.put({ key: 'tablesVersion', value: TABLES_VERSION });
    // Searches on screen watch this marker and refresh when it changes.
    await db.meta.put({ key: 'tablesLoadedAt', value: new Date().toISOString() });
  });
  bumpTablesGeneration();
  return 'loaded';
}
