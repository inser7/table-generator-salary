const ENTRY_LINE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s*[-–—]\s*(.+)$/u;

/**
 * @param {string} raw
 */
export function splitSourceEntries(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  /** @type {Array<{ startLine: number, headerLine: string, date: string, lines: string[] }>} */
  const blocks = [];
  /** @type {{ startLine: number, headerLine: string, date: string, lines: string[] } | null} */
  let current = null;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '') {
      continue;
    }

    const entry = trimmed.match(ENTRY_LINE_RE);
    if (entry) {
      if (current) {
        blocks.push(current);
      }
      const [, d, m, y] = entry;
      current = {
        startLine: i,
        headerLine: trimmed,
        date: `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`,
        lines: [lines[i]],
      };
      continue;
    }

    if (current) {
      current.lines.push(lines[i]);
    }
  }

  if (current) {
    blocks.push(current);
  }

  return blocks;
}

/**
 * @param {string | undefined} value
 */
function normalizeEntryDate(value) {
  if (!value || typeof value !== 'string') {
    return '';
  }
  const match = value.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/u);
  if (!match) {
    return '';
  }
  const [, d, m, y] = match;
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

/**
 * @param {Array<{ kind: string, message: string, source_hint?: string, entry_date?: string, parsed_row_index?: number }>} issues
 * @param {string} sourceText
 * @param {Array<{ date: string, description: string }>} parsedRows
 */
export function resolveVerifyHighlights(issues, sourceText, parsedRows) {
  const blocks = splitSourceEntries(sourceText);
  /** @type {Set<number>} */
  const rowIndexes = new Set();
  /** @type {Set<number>} */
  const blockIndexes = new Set();

  for (const issue of issues) {
    const rowFromIssue = Number(issue.parsed_row_index);
    if (Number.isInteger(rowFromIssue) && rowFromIssue >= 1 && rowFromIssue <= parsedRows.length) {
      rowIndexes.add(rowFromIssue - 1);
      if (rowFromIssue - 1 < blocks.length) {
        blockIndexes.add(rowFromIssue - 1);
      }
    }

    const entryDate = normalizeEntryDate(issue.entry_date);
    if (entryDate) {
      blocks.forEach((block, index) => {
        if (block.date === entryDate) {
          blockIndexes.add(index);
        }
      });
      parsedRows.forEach((row, index) => {
        if (row.date === entryDate) {
          rowIndexes.add(index);
        }
      });
    }

    const hint = (issue.source_hint || '').trim();
    if (hint.length >= 6) {
      const hintLower = hint.toLowerCase();
      blocks.forEach((block, index) => {
        const chunk = block.lines.join('\n').toLowerCase();
        if (chunk.includes(hintLower) || block.headerLine.toLowerCase().includes(hintLower)) {
          blockIndexes.add(index);
          if (index < parsedRows.length) {
            rowIndexes.add(index);
          }
        }
      });
    }
  }

  return { blocks, rowIndexes, blockIndexes };
}

/**
 * @param {string} sourceText
 * @param {Set<number>} blockIndexes
 * @param {ReturnType<typeof splitSourceEntries>} blocks
 */
export function renderHighlightedSourceHtml(sourceText, blockIndexes, blocks) {
  if (blockIndexes.size === 0) {
    return '';
  }

  const lines = sourceText.replace(/\r\n/g, '\n').split('\n');
  /** @type {Set<number>} */
  const markedLines = new Set();
  for (const index of blockIndexes) {
    const block = blocks[index];
    if (!block) {
      continue;
    }
    for (let line = block.startLine; line < block.startLine + block.lines.length; line += 1) {
      markedLines.add(line);
    }
  }

  return lines
    .map((line, index) => {
      const text = escapeHtml(line.length > 0 ? line : ' ');
      if (!markedLines.has(index)) {
        return text;
      }
      return `<mark class="source-mark">${text}</mark>`;
    })
    .join('\n');
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}