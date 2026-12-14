import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { backfillHistoryPeriods, periodFromSourceText } from './history-period.js';
import { sanitizeVerifyModel } from './verify-model.js';

const MAX_HISTORY = 80;
const DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';

/** @type {Database.Database | null} */
let db = null;

export function initDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'app.sqlite');
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      rate_per_hour INTEGER NOT NULL DEFAULT 1500,
      openrouter_api_key TEXT NOT NULL DEFAULT '',
      verify_model TEXT NOT NULL DEFAULT '${DEFAULT_MODEL}'
    );
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      source_text TEXT NOT NULL,
      rate_per_hour INTEGER NOT NULL,
      row_count INTEGER NOT NULL,
      total_minutes INTEGER NOT NULL,
      total_amount INTEGER NOT NULL,
      image_mime TEXT NOT NULL,
      image_blob BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_created_at_idx ON history(created_at DESC);
  `);

  const historyCols = db.prepare('PRAGMA table_info(history)').all();
  if (!historyCols.some((col) => col.name === 'period_from')) {
    db.exec(`
      ALTER TABLE history ADD COLUMN period_from TEXT NOT NULL DEFAULT '';
      ALTER TABLE history ADD COLUMN period_to TEXT NOT NULL DEFAULT '';
      ALTER TABLE history ADD COLUMN period_label TEXT NOT NULL DEFAULT '';
    `);
  }
  backfillHistoryPeriods(db);

  const row = db.prepare('SELECT id FROM settings WHERE id = 1').get();
  if (!row) {
    db.prepare(
      'INSERT INTO settings (id, rate_per_hour, openrouter_api_key, verify_model) VALUES (1, 1500, ?, ?)',
    ).run(process.env.OPENROUTER_API_KEY || process.env.VITE_OPENROUTER_API_KEY || '', DEFAULT_MODEL);
  }

  return db;
}

export function getDb() {
  if (!db) {
    throw new Error('Database is not initialized');
  }
  return db;
}

export function getSettings() {
  const row = getDb().prepare(
    'SELECT rate_per_hour AS ratePerHour, openrouter_api_key AS openrouterApiKey, verify_model AS verifyModel FROM settings WHERE id = 1',
  ).get();
  const settings = row ?? {
    ratePerHour: 1500,
    openrouterApiKey: '',
    verifyModel: DEFAULT_MODEL,
  };
  return {
    ...settings,
    verifyModel: sanitizeVerifyModel(settings.verifyModel),
  };
}

export function saveSettings({ ratePerHour, openrouterApiKey, verifyModel }) {
  getDb().prepare(`
    UPDATE settings SET
      rate_per_hour = ?,
      openrouter_api_key = ?,
      verify_model = ?
    WHERE id = 1
  `).run(
    Math.max(0, Number(ratePerHour) || 0),
    String(openrouterApiKey ?? ''),
    sanitizeVerifyModel(verifyModel),
  );
  return getSettings();
}

export function listHistory() {
  const rows = getDb().prepare(`
    SELECT
      id,
      created_at AS createdAt,
      rate_per_hour AS ratePerHour,
      row_count AS rowCount,
      total_minutes AS totalMinutes,
      total_amount AS totalAmount,
      period_from AS periodFrom,
      period_to AS periodTo,
      period_label AS periodLabel,
      source_text AS sourceText
    FROM history
    ORDER BY datetime(created_at) DESC
    LIMIT ?
  `).all(MAX_HISTORY);

  const database = getDb();
  const updatePeriod = database.prepare(`
    UPDATE history
    SET period_from = ?, period_to = ?, period_label = ?
    WHERE id = ?
  `);

  return rows.map((row) => {
    let { periodFrom, periodTo, periodLabel } = row;
    if (!periodLabel?.trim()) {
      const period = periodFromSourceText(row.sourceText);
      periodFrom = period.periodFrom;
      periodTo = period.periodTo;
      periodLabel = period.periodLabel;
      if (periodLabel) {
        updatePeriod.run(periodFrom, periodTo, periodLabel, row.id);
      }
    }

    return {
      id: row.id,
      createdAt: row.createdAt,
      ratePerHour: row.ratePerHour,
      rowCount: row.rowCount,
      totalMinutes: row.totalMinutes,
      totalAmount: row.totalAmount,
      periodFrom,
      periodTo,
      periodLabel,
      sourcePreview: row.sourceText.slice(0, 240),
    };
  });
}

export function getHistoryImage(id) {
  return getDb().prepare(
    'SELECT image_mime AS imageMime, image_blob AS imageBlob FROM history WHERE id = ?',
  ).get(id);
}

export function getHistorySource(id) {
  return getDb().prepare(
    'SELECT id, created_at AS createdAt, source_text AS sourceText FROM history WHERE id = ?',
  ).get(id);
}

export function insertHistory({
  sourceText,
  ratePerHour,
  rowCount,
  totalMinutes,
  totalAmount,
  periodFrom,
  periodTo,
  periodLabel,
  imageMime,
  imageBuffer,
}) {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const database = getDb();

  let resolvedFrom = periodFrom;
  let resolvedTo = periodTo;
  let resolvedLabel = periodLabel;
  if (!resolvedLabel?.trim()) {
    const period = periodFromSourceText(sourceText);
    resolvedFrom = period.periodFrom;
    resolvedTo = period.periodTo;
    resolvedLabel = period.periodLabel;
  }

  database.prepare(`
    INSERT INTO history (
      id, created_at, source_text, rate_per_hour, row_count,
      total_minutes, total_amount, period_from, period_to, period_label,
      image_mime, image_blob
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    createdAt,
    sourceText,
    ratePerHour,
    rowCount,
    totalMinutes,
    totalAmount,
    String(resolvedFrom ?? ''),
    String(resolvedTo ?? ''),
    String(resolvedLabel ?? ''),
    imageMime,
    imageBuffer,
  );

  const count = database.prepare('SELECT COUNT(*) AS c FROM history').get().c;
  if (count > MAX_HISTORY) {
    database.prepare(`
      DELETE FROM history
      WHERE id IN (
        SELECT id FROM history
        ORDER BY datetime(created_at) ASC
        LIMIT ?
      )
    `).run(count - MAX_HISTORY);
  }

  return { id, createdAt };
}

export function clearHistory() {
  getDb().prepare('DELETE FROM history').run();
}

export { DEFAULT_MODEL };