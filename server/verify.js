import { DEFAULT_MODEL } from './db.js';
import { sanitizeVerifyModel } from './verify-model.js';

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
          entry_date: { type: 'string' },
          parsed_row_index: { type: 'integer' },
        },
        required: ['kind', 'message', 'source_hint', 'entry_date', 'parsed_row_index'],
      },
    },
    ai_totals: {
      type: 'object',
      additionalProperties: false,
      properties: {
        entry_count: { type: 'integer' },
        total_minutes: { type: 'integer' },
        total_duration_label: { type: 'string' },
      },
      required: ['entry_count', 'total_minutes', 'total_duration_label'],
    },
  },
  required: ['ok', 'summary', 'issues', 'ai_totals'],
};

export async function verifyParsingWithAi({
  apiKey,
  model,
  sourceText,
  parsedRows,
  totals,
}) {
  const chosenModel = sanitizeVerifyModel(model);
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
- Время может быть: «2 часа», «2 ч», «45 мин», «2 ч 30 мин», «1:30», «2 часа 10 минут», «1,5 часа».
- Сверь число записей, даты, длительность (в минутах) и что описание не обрезано и не склеено.
- Отдельно пересчитай из исходного текста все записи и сумму минут; заполни ai_totals (total_duration_label по-русски, например «14 ч 40 мин»).
- wrong_duration ставь только если ожидаемые и фактические минуты реально различаются; если числа совпадают — issue не добавляй.
- ok=true только если существенных расхождений нет.
- issues — конкретные расхождения на русском.
- Для каждого issue: source_hint — цитата из исходника (лучше полная строка «ДД.ММ.ГГГГ — время»); entry_date — дата этой записи или ""; parsed_row_index — номер объекта в rows (1..N) или 0, если ко всей таблице.`;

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
    const suffix =
      response.status === 503
        ? ' Провайдер модели временно недоступен — выберите google/gemini-2.5-flash-lite и повторите через минуту.'
        : '';
    throw new Error(`OpenRouter ${response.status}: ${body.slice(0, 280)}${suffix}`);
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