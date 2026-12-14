import { describe, expect, it } from 'vitest';
import { sanitizeVerifyModel } from '../server/verify-model.js';

describe('sanitizeVerifyModel', () => {
  it('replaces router and free models with default', () => {
    expect(sanitizeVerifyModel('openrouter/free')).toBe('google/gemini-2.5-flash-lite');
    expect(sanitizeVerifyModel('google/gemma-4:free')).toBe('google/gemini-2.5-flash-lite');
    expect(sanitizeVerifyModel('openai/gpt-4o-mini')).toBe('openai/gpt-4o-mini');
  });
});