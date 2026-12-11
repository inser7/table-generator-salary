import { DEFAULT_MODEL } from './db.js';

const schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    summary: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: {
            type: 'string',
            enum: ['missing_entry', 'extra_entry', 'wrong_date', 'wrong_duration', 'wrong_description', 'other'],
          },
          message: { type: 'string' },
          source_hint: { type: 'string' },
        },
        required: ['kind', 'message', 'source_hint'],
      },
    },
  },
  required: ['ok', 'summary', 'issues'],
};

export async function verifyParsingWithAi({
  apiKey,
  model,
  sourceText,
  parsedRows,
  totals,
}) {
  const chosenModel = model?.trim() || DEFAULT_MODEL;
  if (!apiKey) {
    throw new Error('Укажите OpenRouter API key в настройках.');
  }

  const userPrompt = `Ты проверяешь, что парсер отчёта о работе правильно разбил исходный текст на строки таблицы.

Исходный текст пользователя:
---
${sourceText}
---

Результат парсера (JSON):
${JSON.stringify({ rows: parsedRows, totals }, null, 2)}

Правила:
- Каждая запись в исходнике начинается со строки «ДД.ММ.ГГГГ -/— время», дальше описание до следующей такой строки.
- Время может быть: «2 часа», «45 мин», «2 часа 10 минут», «1,5 часа».
- Сверь число записей, даты, длительность (в минутах) и что описание не обрезано и не склеено.
- ok=true только если существенных расхождений нет.
- issues — конкретные расхождения на русском.`;

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost',
      'X-Title': 'ai-table-generator verify',
    },
    body: JSON.stringify({
      model: chosenModel,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'Отвечай строго JSON по схеме. Будь строгим к ошибкам парсинга.',
        },
        { role: 'user', content: userPrompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'parse_verification',
          strict: true,
          schema,
        },
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenRouter ${response.status}: ${body.slice(0, 400)}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('Пустой ответ модели');
  }

  return {
    result: JSON.parse(content),
    usage: data.usage,
    model: chosenModel,
  };
}