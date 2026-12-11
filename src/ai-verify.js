import { verifyParsingRemote } from './api.js';

export const DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';

export async function verifyParsingWithAi(opts) {
  return verifyParsingRemote({
    sourceText: opts.sourceText,
    parsedRows: opts.parsedRows,
    totals: opts.totals,
    verifyModel: opts.model,
  });
}