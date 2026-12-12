import { describe, expect, it } from 'vitest';
import {
  mapOpenRouterModels,
  pickCheapVerifyModels,
} from '../server/openrouter-models.js';

describe('pickCheapVerifyModels', () => {
  it('returns pinned Gemini and drops free/auto noise', () => {
    const catalog = mapOpenRouterModels({
      data: [
        {
          id: 'openrouter/auto',
          name: 'Auto',
          endpoints: ['/api/v1/chat/completions'],
          architecture: { output_modalities: ['text'] },
          pricing: { prompt: '-2', completion: '-2' },
        },
        {
          id: 'google/gemini-2.5-flash-lite',
          name: 'Gemini Flash Lite',
          endpoints: ['/api/v1/chat/completions'],
          architecture: { output_modalities: ['text'] },
          pricing: { prompt: '0.0000001', completion: '0.0000004' },
        },
        {
          id: 'openai/gpt-4o-mini',
          name: 'GPT-4o Mini',
          endpoints: ['/api/v1/chat/completions'],
          architecture: { output_modalities: ['text'] },
          pricing: { prompt: '0.00000015', completion: '0.0000006' },
        },
        {
          id: 'google/gemma-4-26b-a4b-it:free',
          name: 'Gemma Free',
          endpoints: ['/api/v1/chat/completions'],
          architecture: { output_modalities: ['text'] },
          pricing: { prompt: '0', completion: '0' },
        },
        {
          id: 'openai/gpt-4.1',
          name: 'Dear',
          endpoints: ['/api/v1/chat/completions'],
          architecture: { output_modalities: ['text'] },
          pricing: { prompt: '0.00001', completion: '0.00002' },
        },
      ],
    });

    const picked = pickCheapVerifyModels(catalog);
    expect(picked.map((m) => m.id)).toEqual([
      'google/gemini-2.5-flash-lite',
      'openai/gpt-4o-mini',
    ]);
    expect(picked.length).toBeLessThanOrEqual(25);
  });
});