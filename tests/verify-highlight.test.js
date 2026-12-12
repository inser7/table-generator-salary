import { describe, expect, it } from 'vitest';
import { resolveVerifyHighlights } from '../src/verify-highlight.js';

describe('resolveVerifyHighlights', () => {
  it('maps issues to row and block indexes', () => {
    const source = `13.11.2026 - 2 ч 30 мин

Weeek #51

14.11.2026 - 1 час

Task B`;

    const rows = [
      { date: '13.11.2026', description: 'Weeek #51' },
      { date: '14.11.2026', description: 'Task B' },
    ];

    const { rowIndexes, blockIndexes } = resolveVerifyHighlights(
      [
        {
          kind: 'wrong_duration',
          message: 'test',
          source_hint: '13.11.2026 - 2 ч 30 мин',
          entry_date: '13.11.2026',
          parsed_row_index: 1,
        },
      ],
      source,
      rows,
    );

    expect(rowIndexes.has(0)).toBe(true);
    expect(blockIndexes.has(0)).toBe(true);
  });
});