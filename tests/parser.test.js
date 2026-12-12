import { describe, expect, it } from 'vitest';
import {
  parseDurationToMinutes,
  parseWorkLog,
  buildTableModel,
  formatHoursColumn,
  formatReportPeriod,
} from '../src/parser.js';

describe('parseDurationToMinutes', () => {
  it('parses mixed formats', () => {
    expect(parseDurationToMinutes('2 часа 10 минут')).toBe(130);
    expect(parseDurationToMinutes('2 ч 30 мин')).toBe(150);
    expect(parseDurationToMinutes('1 ч 40 мин')).toBe(100);
    expect(parseDurationToMinutes('3 ч 30 мин')).toBe(210);
    expect(parseDurationToMinutes('1:30')).toBe(90);
    expect(parseDurationToMinutes('0:45')).toBe(45);
    expect(parseDurationToMinutes('2:00')).toBe(120);
    expect(parseDurationToMinutes('1 час')).toBe(60);
    expect(parseDurationToMinutes('1,5 часа')).toBe(90);
    expect(parseDurationToMinutes('45 мин')).toBe(45);
    expect(parseDurationToMinutes('15 минут')).toBe(15);
  });
});

describe('formatReportPeriod', () => {
  it('builds range and single-day labels', () => {
    expect(
      formatReportPeriod([
        { date: '25.11.2026' },
        { date: '13.11.2026' },
      ]).periodLabel,
    ).toBe('13.11.2026 — 25.11.2026');
    expect(formatReportPeriod([{ date: '07.12.2026' }]).periodLabel).toBe('07.12.2026');
  });
});

describe('parseWorkLog sample totals', () => {
  it('matches expected 14h40 at rate 1500', () => {
    const raw = `13.11.2026 - 2 часа

Weeek #33 — справочник

13.11.2026 - 45 мин

Week #42 - блокировка

13.11.2026 - 2 часа 10 минут

Weeek #51 — статусы

14.11.2026 - 1 час

Weeek #49

16.11.2026 — 1,5 часа

Weeek #50`;

    const { rows, errors } = parseWorkLog(raw);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(5);

    const model = buildTableModel(rows, 1500);
    expect(model.totalMinutes).toBe(120 + 45 + 130 + 60 + 90);
    expect(formatHoursColumn(model.totalMinutes)).toBe('7:25');
  });
});