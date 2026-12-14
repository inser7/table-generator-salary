const DEFAULT_VERIFY_MODEL = 'google/gemini-2.5-flash-lite';

/**
 * @param {string | undefined} model
 */
export function sanitizeVerifyModel(model) {
  const value = model?.trim();
  if (!value) {
    return DEFAULT_VERIFY_MODEL;
  }
  if (value.includes(':free') || value === 'openrouter/free') {
    return DEFAULT_VERIFY_MODEL;
  }
  if (/^openrouter\//.test(value)) {
    return DEFAULT_VERIFY_MODEL;
  }
  return value;
}