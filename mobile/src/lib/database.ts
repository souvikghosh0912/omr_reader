import * as SQLite from 'expo-sqlite';
import type { AnswerSheet, HistoryItem } from '../types/api';

/**
 * The local database.
 *
 * The app keeps a copy of the answer-sheet library and the scan history so
 * that they are available offline and so that the library can be browsed
 * without a network round trip. The server remains the source of truth.
 */
const DATABASE_NAME = 'omr-reader.db';

let database: SQLite.SQLiteDatabase | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS answer_sheets (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS history (
  id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS answer_sheets_updated_at ON answer_sheets (updated_at DESC);
CREATE INDEX IF NOT EXISTS history_created_at ON history (created_at DESC);
`;

/** Opens the database, creating the schema when needed. */
export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (database) return database;

  database = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await database.execAsync(SCHEMA);
  return database;
}

/** Closes the database. */
export async function closeDatabase(): Promise<void> {
  if (!database) return;
  await database.closeAsync();
  database = null;
}

/** Caches the answer-sheet library. */
export async function cacheAnswerSheets(sheets: readonly AnswerSheet[]): Promise<void> {
  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    for (const sheet of sheets) {
      await db.runAsync(
        `INSERT INTO answer_sheets (id, title, payload, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        sheet.id,
        sheet.title,
        JSON.stringify(sheet),
        sheet.updatedAt,
      );
    }
  });
}

/** Reads the cached answer sheets. */
export async function readCachedAnswerSheets(): Promise<AnswerSheet[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ payload: string }>(
    'SELECT payload FROM answer_sheets ORDER BY updated_at DESC',
  );
  return rows.map((row) => JSON.parse(row.payload) as AnswerSheet);
}

/** Removes one cached answer sheet. */
export async function removeCachedAnswerSheet(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM answer_sheets WHERE id = ?', id);
}

/** Caches the scan history. */
export async function cacheHistory(items: readonly HistoryItem[]): Promise<void> {
  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    for (const item of items) {
      await db.runAsync(
        `INSERT INTO history (id, payload, created_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           payload = excluded.payload,
           created_at = excluded.created_at`,
        item.id,
        JSON.stringify(item),
        item.createdAt,
      );
    }
  });
}

/** Reads the cached history. */
export async function readCachedHistory(): Promise<HistoryItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ payload: string }>(
    'SELECT payload FROM history ORDER BY created_at DESC',
  );
  return rows.map((row) => JSON.parse(row.payload) as HistoryItem);
}

/** Removes one cached history entry. */
export async function removeCachedHistory(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM history WHERE id = ?', id);
}

/** Reads a setting from the local key/value table. */
export async function readSetting(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

/** Writes a setting to the local key/value table. */
export async function writeSetting(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

/** Removes a setting from the local key/value table. */
export async function removeSetting(key: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM settings WHERE key = ?', key);
}
