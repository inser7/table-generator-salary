const MODELS_URL = 'https://openrouter.ai/api/v1/models';
const CACHE_MS = 60 * 60 * 1000;

/** @type {{ fetchedAt: number, models: ReturnType<typeof pickCheapVerifyModels> } | null} */
let cache = null;

/** @type {string[]} always in list when API returns them */
const PINNED_MODEL_IDS = [
  'google/gemini-2.5-flash-lite',
  'google/gemini-2.5-flash',
  'openai/gpt-4o-mini',
];

const CHEAP_MAX_SORT_KEY = 4;
const CHEAP_MAX_MODELS = 25;

/**
 * @param {string | undefined} pricePerToken
 */
export function formatUsdPerMillionTokens(pricePerToken) {
  const perToken = Number(pricePerToken);
  if (!Number.isFinite(perToken) || perToken === 0) {
    return 'бесплатно';
  }
  const perM = perToken * 1_000_000;
  if (perM < 0.01) {
    return `$${perM.toFixed(4)}`;
  }
  if (perM < 1) {
    return `$${perM.toFixed(3)}`;
  }
  return `$${perM.toFixed(2)}`;
}

/**
 * @param {unknown} raw
 */
export function mapOpenRouterModels(raw) {
  const list = Array.isArray(raw?.data) ? raw.data : [];
  /** @type {Array<{
   *   id: string,
   *   name: string,
   *   sortKey: number,
   *   priceLabel: string,
   *   compactPriceLabel: string,
   * }>} */
  const mapped = [];

  for (const item of list) {
    const id = typeof item?.id === 'string' ? item.id : '';
    if (!id) {
      continue;
    }

    const endpoints = Array.isArray(item.endpoints) ? item.endpoints : [];
    if (!endpoints.includes('/api/v1/chat/completions')) {
      continue;
    }

    const outputModalities = item?.architecture?.output_modalities;
    if (!Array.isArray(outputModalities) || !outputModalities.includes('text')) {
      continue;
    }

    const prompt = Number(item?.pricing?.prompt ?? NaN);
    const completion = Number(item?.pricing?.completion ?? NaN);
    const promptUsdPerM = Number.isFinite(prompt) ? prompt * 1_000_000 : Infinity;
    const completionUsdPerM = Number.isFinite(completion) ? completion * 1_000_000 : Infinity;
    const sortKey = promptUsdPerM + completionUsdPerM;

    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim()
      : id;

    const inLabel = formatUsdPerMillionTokens(item?.pricing?.prompt);
    const outLabel = formatUsdPerMillionTokens(item?.pricing?.completion);
    const priceLabel = `${inLabel} in · ${outLabel} out / 1M`;
    const compactPriceLabel =
      sortKey === Infinity ? '—' : `$${sortKey < 1 ? sortKey.toFixed(3) : sortKey.toFixed(2)}/1M`;

    mapped.push({
      id,
      name,
      sortKey,
      priceLabel,
      compactPriceLabel,
    });
  }

  mapped.sort((a, b) => {
    if (a.sortKey !== b.sortKey) {
      return a.sortKey - b.sortKey;
    }
    return a.name.localeCompare(b.name, 'en');
  });

  return mapped;
}

/**
 * @param {{ id: string, name: string, sortKey: number }} model
 */
function isCheapVerifyCandidate(model) {
  const { id, sortKey } = model;
  if (!Number.isFinite(sortKey) || sortKey <= 0 || sortKey > CHEAP_MAX_SORT_KEY) {
    return false;
  }
  if (id.startsWith('openrouter/') || id.startsWith('~')) {
    return false;
  }
  if (id.includes(':batch') || id.includes(':free')) {
    return false;
  }
  if (/(auto|router|embed|image|audio|vl|vision|lyria|nemotron|switchyard|fusion|bodybuilder)/i.test(id)) {
    return false;
  }
  if (!/^(google|openai|anthropic|deepseek|meta-llama|mistralai|qwen)\//.test(id)) {
    return false;
  }
  if (PINNED_MODEL_IDS.some((pinned) => id === pinned || id.startsWith(pinned))) {
    return true;
  }
  const hay = `${id} ${model.name}`.toLowerCase();
  return /(flash|mini|nano|haiku|lite|gpt-4o|gemini|deepseek-chat|small)/.test(hay);
}

/**
 * @param {ReturnType<typeof mapOpenRouterModels>} catalog
 */
export function pickCheapVerifyModels(catalog) {
  const cheap = catalog.filter(isCheapVerifyCandidate);
  const byId = new Map(cheap.map((m) => [m.id, m]));

  /** @type {typeof cheap} */
  const picked = [];
  const used = new Set();

  for (const id of PINNED_MODEL_IDS) {
    const exact = byId.get(id);
    if (exact && !used.has(id)) {
      picked.push(exact);
      used.add(id);
      continue;
    }
    const fuzzy = cheap.find((m) => m.id.startsWith(id) && !used.has(m.id));
    if (fuzzy) {
      picked.push(fuzzy);
      used.add(fuzzy.id);
    }
  }

  for (const model of cheap) {
    if (used.has(model.id)) {
      continue;
    }
    picked.push(model);
    used.add(model.id);
    if (picked.length >= CHEAP_MAX_MODELS) {
      break;
    }
  }

  return picked.sort((a, b) => a.sortKey - b.sortKey);
}

/**
 * @param {string} [apiKey]
 */
export async function fetchOpenRouterModels(apiKey) {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < CACHE_MS) {
    return cache.models;
  }

  const headers = { Accept: 'application/json' };
  const key = apiKey?.trim();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }

  const response = await fetch(MODELS_URL, { headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenRouter models ${response.status}: ${body.slice(0, 200)}`);
  }

  const payload = await response.json();
  const models = pickCheapVerifyModels(mapOpenRouterModels(payload));
  cache = { fetchedAt: now, models };
  return models;
}