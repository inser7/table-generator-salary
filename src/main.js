import html2canvas from 'html2canvas';
import { parseWorkLog, buildTableModel } from './parser.js';
import { renderTableHtml } from './render-table.js';
import {
  saveHistoryEntry,
  listHistory,
  clearHistory,
  historyImageUrl,
  fetchSettings,
  saveSettingsRemote,
} from './api.js';
import { verifyParsingWithAi, DEFAULT_MODEL } from './ai-verify.js';

/** @type {ReturnType<buildTableModel> | null} */
let currentModel = null;
/** @type {string} */
let currentSource = '';

/** @type {{ ratePerHour: number, apiKey: string, verifyModel: string }} */
let settings = {
  ratePerHour: 1500,
  apiKey: '',
  verifyModel: DEFAULT_MODEL,
};

const els = {
  app: document.querySelector('#app'),
};

async function loadSettings() {
  try {
    const remote = await fetchSettings();
    settings = {
      ratePerHour: remote.ratePerHour ?? 1500,
      apiKey: remote.openrouterApiKey ?? '',
      verifyModel: remote.verifyModel || DEFAULT_MODEL,
    };
  } catch {
    settings = {
      ratePerHour: 1500,
      apiKey: import.meta.env.VITE_OPENROUTER_API_KEY || '',
      verifyModel: DEFAULT_MODEL,
    };
  }
}

async function persistSettings(next) {
  settings = { ...settings, ...next };
  try {
    const saved = await saveSettingsRemote(settings);
    settings.apiKey = saved.openrouterApiKey ?? settings.apiKey;
    settings.ratePerHour = saved.ratePerHour ?? settings.ratePerHour;
    settings.verifyModel = saved.verifyModel || settings.verifyModel;
  } catch (e) {
    document.querySelector('#parse-status').textContent = `Не сохранили настройки: ${e.message}`;
    document.querySelector('#parse-status').className = 'status err';
  }
}

function mount() {
  els.app.innerHTML = `
    <div class="layout">
      <section class="panel">
        <h2>Исходный текст</h2>
        <div class="settings-grid">
          <label>Ставка, ₽/час
            <input id="rate" type="number" min="0" step="50" value="${settings.ratePerHour}" />
          </label>
          <label>Модель проверки (OpenRouter)
            <input id="verify-model" type="text" value="${escapeAttr(settings.verifyModel)}" />
          </label>
        </div>
        <label>OpenRouter API key (SQLite на сервере)
          <input id="api-key" type="password" placeholder="sk-or-v1-..." value="${escapeAttr(settings.apiKey)}" autocomplete="off" />
        </label>
        <textarea id="source" placeholder="Вставьте отчёт: строка с датой и временем, затем описание…"></textarea>
        <div class="toolbar">
          <button type="button" class="primary" id="btn-build">Собрать таблицу</button>
          <button type="button" id="btn-png" disabled>Скачать PNG</button>
          <button type="button" id="btn-save" disabled>В историю + PNG</button>
          <button type="button" id="btn-ai" disabled>Проверить парсинг (AI)</button>
        </div>
        <div id="parse-status" class="status"></div>
        <pre id="parse-errors" class="errors"></pre>
        <div id="ai-result" class="ai-result" hidden></div>
      </section>

      <section class="panel">
        <h2>Превью (для картинки)</h2>
        <div class="preview-wrap" id="preview"></div>
      </section>

      <section class="panel">
        <h2>История</h2>
        <div class="toolbar">
          <button type="button" id="btn-refresh-history">Обновить</button>
          <button type="button" id="btn-clear-history">Очистить</button>
        </div>
        <div id="history" class="history-list"></div>
        <p class="hint">SQLite в Docker volume (каталог data/ на хосте).</p>
      </section>
    </div>
  `;

  bindHandlers();
  refreshHistory();
}

function escapeAttr(v) {
  return String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;');
}

function readSettingsFromUi() {
  const ratePerHour = Number(document.querySelector('#rate').value) || 0;
  const apiKey = document.querySelector('#api-key').value.trim();
  const verifyModel = document.querySelector('#verify-model').value.trim() || DEFAULT_MODEL;
  persistSettings({ ratePerHour, apiKey, verifyModel });
  return { ratePerHour, apiKey, verifyModel };
}

function bindHandlers() {
  document.querySelector('#btn-build').addEventListener('click', buildFromSource);
  document.querySelector('#btn-png').addEventListener('click', () => downloadPng());
  document.querySelector('#btn-save').addEventListener('click', () => saveToHistory());
  document.querySelector('#btn-ai').addEventListener('click', () => runAiVerify());
  document.querySelector('#btn-refresh-history').addEventListener('click', refreshHistory);
  document.querySelector('#btn-clear-history').addEventListener('click', async () => {
    if (window.confirm('Удалить всю историю?')) {
      await clearHistory();
      await refreshHistory();
    }
  });

  for (const id of ['rate', 'api-key', 'verify-model']) {
    document.querySelector(`#${id}`).addEventListener('change', () => {
      readSettingsFromUi();
      if (currentModel) {
        buildFromSource();
      }
    });
  }
}

function buildFromSource() {
  const { ratePerHour } = readSettingsFromUi();
  currentSource = document.querySelector('#source').value;
  const { rows, errors } = parseWorkLog(currentSource);

  const statusEl = document.querySelector('#parse-status');
  const errorsEl = document.querySelector('#parse-errors');
  errorsEl.textContent = errors.join('\n');

  if (rows.length === 0) {
    currentModel = null;
    document.querySelector('#preview').innerHTML = '<p class="hint">Нет строк для таблицы.</p>';
    statusEl.textContent = 'Добавьте текст с датами.';
    statusEl.className = 'status err';
    setActionButtons(false);
    return;
  }

  currentModel = buildTableModel(rows, ratePerHour);
  document.querySelector('#preview').innerHTML = renderTableHtml(currentModel);
  statusEl.textContent = `Строк: ${currentModel.rows.length} · Итого: ${currentModel.totalDurationLabel} · ${currentModel.totalAmountLabel}`;
  statusEl.className = 'status ok';
  setActionButtons(true);
  document.querySelector('#ai-result').hidden = true;
}

function setActionButtons(enabled) {
  for (const id of ['btn-png', 'btn-save', 'btn-ai']) {
    document.querySelector(`#${id}`).disabled = !enabled;
  }
}

async function capturePngBlob() {
  const node = document.querySelector('#report-capture-root');
  if (!node || !currentModel) {
    throw new Error('Сначала соберите таблицу.');
  }
  const canvas = await html2canvas(node, {
    backgroundColor: '#ffffff',
    scale: 2,
    useCORS: true,
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Не удалось создать PNG'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

async function downloadPng() {
  const blob = await capturePngBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `report-${new Date().toISOString().slice(0, 10)}.png`;
  a.click();
  URL.revokeObjectURL(url);
}

async function saveToHistory() {
  if (!currentModel) {
    return;
  }
  const blob = await capturePngBlob();
  const saved = await saveHistoryEntry({
    sourceText: currentSource,
    ratePerHour: currentModel.ratePerHour,
    rowCount: currentModel.rows.length,
    totalMinutes: currentModel.totalMinutes,
    totalAmount: currentModel.totalAmount,
    imageBlob: blob,
  });
  document.querySelector('#parse-status').textContent += ` · Сохранено в историю (${saved.id.slice(0, 8)}…)`;
  await refreshHistory();
}

async function runAiVerify() {
  readSettingsFromUi();
  const box = document.querySelector('#ai-result');
  box.hidden = false;
  box.className = 'ai-result';
  box.textContent = 'Проверяем через OpenRouter…';

  try {
    const parsedRows = currentModel.rows.map((r) => ({
      date: r.date,
      description: r.description,
      minutes: r.minutes,
      hoursLabel: r.hoursLabel,
    }));
    const { result, usage, model } = await verifyParsingWithAi({
      sourceText: currentSource,
      parsedRows,
      totals: {
        totalMinutes: currentModel.totalMinutes,
        totalAmount: currentModel.totalAmount,
        ratePerHour: currentModel.ratePerHour,
      },
      model: settings.verifyModel,
    });

    const cost = usage?.cost != null ? ` (~$${usage.cost})` : '';
    const lines = [
      result.ok ? '✓ Парсинг согласован' : '✗ Есть расхождения',
      result.summary,
      '',
      ...result.issues.map((i) => `• [${i.kind}] ${i.message}${i.source_hint ? ` (${i.source_hint})` : ''}`),
      '',
      `Модель: ${model}${cost}`,
    ];
    box.textContent = lines.join('\n');
    box.classList.add(result.ok ? 'ok' : 'bad');
  } catch (e) {
    box.textContent = e.message;
    box.classList.add('bad');
  }
}

async function refreshHistory() {
  const listEl = document.querySelector('#history');
  if (!listEl) {
    return;
  }

  let items = [];
  try {
    items = await listHistory();
  } catch (e) {
    listEl.innerHTML = `<p class="hint status err">API недоступен: ${escapeHtml(e.message)}</p>`;
    return;
  }

  if (items.length === 0) {
    listEl.innerHTML = '<p class="hint">Пока пусто.</p>';
    return;
  }

  listEl.innerHTML = '';
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item';
    const date = new Date(item.createdAt).toLocaleString('ru-RU');
    const imageUrl = historyImageUrl(item.id);
    btn.innerHTML = `
      <img src="${imageUrl}" alt="" loading="lazy" />
      <div>
        <strong>${item.rowCount} строк · ${item.totalAmount.toLocaleString('ru-RU')} ₽</strong>
        <div class="history-meta">${date} · ставка ${item.ratePerHour} ₽/ч</div>
        <div class="history-meta">${escapeHtml(item.sourcePreview)}</div>
      </div>`;
    btn.addEventListener('click', () => {
      window.open(imageUrl, '_blank');
    });
    listEl.appendChild(btn);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

async function bootstrap() {
  await loadSettings();
  mount();
}

bootstrap();