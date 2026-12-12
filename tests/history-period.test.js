import { describe, expect, it } from 'vitest';
import { periodFromSourceText } from '../server/history-period.js';

describe('periodFromSourceText', () => {
  it('uses first and last dates from parsed entries', () => {
    const source = `25.11.2026 - 15 мин

Task late

13.11.2026 - 2 часа

Task early`;

    expect(periodFromSourceText(source).periodLabel).toBe('13.11.2026 — 25.11.2026');
  });
});