import { parseWorkLog, formatReportPeriod } from '../src/parser.js';

/**
 * @param {string} sourceText
 */
export function periodFromSourceText(sourceText) {
  const { rows } = parseWorkLog(sourceText);
  return formatReportPeriod(rows);
}

/**
 * @param {import('better-sqlite3').Database} database
 */
export function backfillHistoryPeriods(database) {
  const stale = database.prepare(`
    SELECT id, source_text AS sourceText
    FROM history
    WHERE period_label IS NULL OR trim(period_label) = ''
  `).all();

  const update = database.prepare(`
    UPDATE history
    SET period_from = ?, period_to = ?, period_label = ?
    WHERE id = ?
  `);

  for (const row of stale) {
    const period = periodFromSourceText(row.sourceText);
    if (!period.periodLabel) {
      continue;
    }
    update.run(period.periodFrom, period.periodTo, period.periodLabel, row.id);
  }
}