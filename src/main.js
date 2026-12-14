import html2canvas from 'html2canvas';
import { parseWorkLog, buildTableModel, formatReportPeriod } from './parser.js';
import { renderTableHtml } from './render-table.js';
import {
  saveHistoryEntry,
  listHistory,
  clearHistory,
  historyImageUrl,
  fetchSettings,
  saveSettingsRemote,
  fetchOpenRouterModelsRemote,
} from './api.js';
import { verifyParsingWithAi, DEFAULT_MODEL } from './ai-verify.js';
import {
  resolveVerifyHighlights,
  renderHighlightedSourceHtml,
} from './verify-highlight.js';

/** @type {ReturnType<buildTableModel> | null} */
let currentModel = null;
/** @type {string} */
let currentSource = '';
/** @type {{ rowIndexes: Set<number>, highlightTotals: boolean }} */
let verifyHighlightState = { rowIndexes: new Set(), highlightTotals: false };

/** @type {{ ratePerHour: number, apiKey: string, verifyModel: string }} */
let settings = {
  ratePerHour: 1500,
  apiKey: '',
  verifyModel: DEFAULT_MODEL,
};

const els = {
  app: document.querySelector('#app'),
};

const CLEAR_HISTORY_PHRASE = 'ОЧИСТИТЬ';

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
          <label class="settings-model">Модель проверки (OpenRouter)
            <select id="verify-model" disabled>
              <option value="${escapeAttr(settings.verifyModel)}">Загрузка…</option>
            </select>
          </label>
        </div>
        <label>OpenRouter API key (SQLite на сервере)
          <input id="api-key" type="password" placeholder="sk-or-v1-..." value="${escapeAttr(settings.apiKey)}" autocomplete="off" />
        </label>
        <textarea id="source" placeholder="Вставьте отчёт: строка с датой и временем, затем описание…"></textarea>
        <div id="source-highlight" class="source-highlight" hidden>
          <p class="hint">Подсветка в исходнике (расхождения с парсером):</p>
          <pre id="source-highlight-pre" class="source-highlight-pre"></pre>
        </div>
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
          <button type="button" class="danger" id="btn-clear-history">Очистить всё…</button>
        </div>
        <div id="history" class="history-list"></div>
        <p class="hint">SQLite в Docker volume (каталог data/ на хосте).</p>
        <dialog id="clear-history-dialog" class="confirm-dialog">
          <h3>Удалить всю историю?</h3>
          <p>Будут удалены все сохранённые отчёты и PNG. Восстановить нельзя.</p>
          <p class="hint">Для подтверждения введите <strong>ОЧИСТИТЬ</strong>:</p>
          <input id="clear-history-confirm" type="text" autocomplete="off" spellcheck="false" />
          <div class="confirm-dialog-actions">
            <button type="button" id="btn-clear-history-cancel">Отмена</button>
            <button type="button" class="danger" id="btn-clear-history-ok" disabled>Удалить всё</button>
          </div>
        </dialog>
      </section>
    </div>
  `;

  bindHandlers();
  refreshHistory();
  void refreshVerifyModelOptions();
}

/** @type {Array<{ id: string, name: string, compactPriceLabel: string, priceLabel: string }>} */
let verifyModelCatalog = [];

function isBlockedVerifyModel(modelId) {
  const id = modelId?.trim() || '';
  return id.includes(':free') || id === 'openrouter/free' || id.startsWith('openrouter/');
}

function shortModelName(name) {
  const idx = name.indexOf(':');
  const tail = idx >= 0 ? name.slice(idx + 1).trim() : name.trim();
  return tail.length > 36 ? `${tail.slice(0, 35)}…` : tail;
}

/** @param {{ compactPriceLabel?: string, priceLabel?: string, sortKey?: number }} model */
function modelListPriceLabel(model) {
  if (model.compactPriceLabel) {
    return model.compactPriceLabel;
  }
  if (Number.isFinite(model.sortKey)) {
    const k = model.sortKey;
    return `$${k < 1 ? k.toFixed(3) : k.toFixed(2)}/1M`;
  }
  if (model.priceLabel) {
    return model.priceLabel;
  }
  return '—';
}

function renderVerifyModelSelect(selectedId) {
  const select = document.querySelector('#verify-model');
  if (!select) {
    return;
  }

  let chosen = selectedId?.trim() || settings.verifyModel || DEFAULT_MODEL;
  if (isBlockedVerifyModel(chosen)) {
    chosen = DEFAULT_MODEL;
  }
  const ids = new Set(verifyModelCatalog.map((m) => m.id));
  const options = [...verifyModelCatalog];
  if (chosen && !ids.has(chosen) && !isBlockedVerifyModel(chosen)) {
    options.unshift({
      id: chosen,
      name: chosen,
      compactPriceLabel: '—',
      priceLabel: chosen,
    });
  }

  select.innerHTML = options
    .map((m) => {
      const label = `${modelListPriceLabel(m)} · ${shortModelName(m.name)}`;
      return `<option value="${escapeAttr(m.id)}" title="${escapeAttr(`${m.name} (${m.id})`)}">${escapeHtml(label)}</option>`;
    })
    .join('');

  select.disabled = options.length === 0;
  select.value = chosen;
}

async function refreshVerifyModelOptions() {
  const select = document.querySelector('#verify-model');
  if (!select) {
    return;
  }

  const previous = select.value || settings.verifyModel;
  select.disabled = true;

  try {
    const { models } = await fetchOpenRouterModelsRemote();
    verifyModelCatalog = models;
    renderVerifyModelSelect(previous);
  } catch (e) {
    const fallback = previous || settings.verifyModel || DEFAULT_MODEL;
    select.innerHTML = `<option value="${escapeAttr(fallback)}" selected>${escapeHtml(fallback)}</option>`;
    select.disabled = false;
  }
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
  const clearDialog = document.querySelector('#clear-history-dialog');
  const clearConfirmInput = document.querySelector('#clear-history-confirm');
  const clearOkBtn = document.querySelector('#btn-clear-history-ok');

  document.querySelector('#btn-clear-history').addEventListener('click', () => {
    if (!clearDialog || !clearConfirmInput || !clearOkBtn) {
      return;
    }
    clearConfirmInput.value = '';
    clearOkBtn.disabled = true;
    clearDialog.showModal();
    clearConfirmInput.focus();
  });

  clearConfirmInput?.addEventListener('input', () => {
    if (!clearOkBtn) {
      return;
    }
    clearOkBtn.disabled = clearConfirmInput.value.trim() !== CLEAR_HISTORY_PHRASE;
  });

  document.querySelector('#btn-clear-history-cancel')?.addEventListener('click', () => {
    clearDialog?.close();
  });

  clearOkBtn?.addEventListener('click', async () => {
    if (clearConfirmInput?.value.trim() !== CLEAR_HISTORY_PHRASE) {
      return;
    }
    clearDialog?.close();
    await clearHistory();
    await refreshHistory();
  });

  clearDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    clearDialog.close();
  });

  for (const id of ['rate', 'verify-model']) {
    document.querySelector(`#${id}`).addEventListener('change', () => {
      readSettingsFromUi();
      if (currentModel) {
        buildFromSource();
      }
    });
  }

  document.querySelector('#api-key').addEventListener('change', () => {
    readSettingsFromUi();
    void refreshVerifyModelOptions();
    if (currentModel) {
      buildFromSource();
    }
  });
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
  verifyHighlightState = { rowIndexes: new Set(), highlightTotals: false };
  clearSourceHighlight();
  document.querySelector('#preview').innerHTML = renderTableHtml(currentModel, {
    highlightRowIndexes: verifyHighlightState.rowIndexes,
    highlightTotals: verifyHighlightState.highlightTotals,
  });
  statusEl.textContent = `Строк: ${currentModel.rows.length} · Итого: ${currentModel.totalDurationLabel} · ${currentModel.totalAmountLabel}`;
  statusEl.className = 'status ok';
  setActionButtons(true);
  document.querySelector('#ai-result').hidden = true;
  document.querySelector('#ai-result').innerHTML = '';
}

function clearSourceHighlight() {
  const wrap = document.querySelector('#source-highlight');
  const pre = document.querySelector('#source-highlight-pre');
  if (wrap) {
    wrap.hidden = true;
  }
  if (pre) {
    pre.innerHTML = '';
  }
}

function scrollPreviewToRow(rowIndex) {
  const row = document.querySelector(`#preview tr[data-row-index="${rowIndex}"]`);
  if (row) {
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('row-verify-flash');
    window.setTimeout(() => row.classList.remove('row-verify-flash'), 1600);
  }
}

/**
 * @param {Array<{ kind: string, message: string, source_hint?: string, entry_date?: string, parsed_row_index?: number }>} issues
 */
function renderVerifyHighlights(issues, totalsMismatch) {
  const parsedRows = currentModel.rows.map((r) => ({
    date: r.date,
    description: r.description,
  }));
  const { blocks, rowIndexes, blockIndexes } = resolveVerifyHighlights(
    issues,
    currentSource,
    parsedRows,
  );

  verifyHighlightState = {
    rowIndexes,
    highlightTotals: totalsMismatch,
  };

  document.querySelector('#preview').innerHTML = renderTableHtml(currentModel, {
    highlightRowIndexes: rowIndexes,
    highlightTotals: totalsMismatch,
  });

  const sourceHtml = renderHighlightedSourceHtml(currentSource, blockIndexes, blocks);
  const wrap = document.querySelector('#source-highlight');
  const pre = document.querySelector('#source-highlight-pre');
  if (wrap && pre && sourceHtml) {
    pre.innerHTML = sourceHtml;
    wrap.hidden = false;
  } else {
    clearSourceHighlight();
  }

  return rowIndexes;
}

const ISSUE_KIND_LABELS = {
  missing_entry: 'нет в таблице',
  extra_entry: 'лишняя строка',
  wrong_date: 'дата',
  wrong_duration: 'длительность',
  wrong_description: 'описание',
  other: 'прочее',
};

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
  const period = formatReportPeriod(currentModel.rows);
  const saved = await saveHistoryEntry({
    sourceText: currentSource,
    ratePerHour: currentModel.ratePerHour,
    rowCount: currentModel.rows.length,
    totalMinutes: currentModel.totalMinutes,
    totalAmount: currentModel.totalAmount,
    periodFrom: period.periodFrom,
    periodTo: period.periodTo,
    periodLabel: period.periodLabel,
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
    const aiTotals = result.ai_totals;
    const totalsMismatch =
      aiTotals &&
      (aiTotals.total_minutes !== currentModel.totalMinutes
        || aiTotals.entry_count !== parsedRows.length);
    const highlightRows = result.issues.length > 0 || totalsMismatch
      ? renderVerifyHighlights(result.issues, totalsMismatch)
      : verifyHighlightState.rowIndexes;

    const issueItems = result.issues.map((issue, idx) => {
      const rowIdx = Number(issue.parsed_row_index);
      const rowAttr = Number.isInteger(rowIdx) && rowIdx >= 1 ? ` data-row-index="${rowIdx - 1}"` : '';
      const kindLabel = ISSUE_KIND_LABELS[issue.kind] || issue.kind;
      const hint = issue.source_hint ? `<span class="ai-issue-hint">${escapeHtml(issue.source_hint)}</span>` : '';
      const jump = rowAttr
        ? ` <button type="button" class="ai-issue-jump" data-row-index="${rowIdx - 1}">к строке ${rowIdx}</button>`
        : '';
      return `<div class="ai-issue"${rowAttr}><strong>${escapeHtml(kindLabel)}</strong>: ${escapeHtml(issue.message)} ${hint}${jump}</div>`;
    });

    box.innerHTML = [
      `<p class="ai-result-lead">${result.ok ? '✓ Парсинг согласован' : '✗ Есть расхождения'}</p>`,
      `<p>${escapeHtml(result.summary)}</p>`,
      `<p>Парсер: ${parsedRows.length} записей · ${escapeHtml(currentModel.totalDurationLabel)} (${currentModel.totalMinutes} мин)</p>`,
      aiTotals
        ? `<p>AI по исходнику: ${aiTotals.entry_count} записей · ${escapeHtml(aiTotals.total_duration_label)} (${aiTotals.total_minutes} мин)</p>`
        : '',
      totalsMismatch
        ? '<p class="ai-result-warn">⚠ Сумма или число записей AI и парсера не совпадают — подсвечена строка «Итого» и затронутые записи.</p>'
        : '',
      issueItems.length > 0 ? `<div class="ai-issues">${issueItems.join('')}</div>` : '',
      highlightRows.size > 0 && !result.ok
        ? '<p class="hint">Подсвечены строки в превью, фрагменты в исходнике ниже textarea и список расхождений.</p>'
        : '',
      `<p class="ai-result-meta">Модель: ${escapeHtml(model)}${escapeHtml(cost)}</p>`,
    ].filter(Boolean).join('');

    box.querySelectorAll('.ai-issue-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rowIndex = Number(btn.getAttribute('data-row-index'));
        if (Number.isInteger(rowIndex)) {
          scrollPreviewToRow(rowIndex);
        }
      });
    });

    box.querySelectorAll('.ai-issue[data-row-index]').forEach((el) => {
      el.addEventListener('click', (event) => {
        if (event.target instanceof HTMLElement && event.target.classList.contains('ai-issue-jump')) {
          return;
        }
        const rowIndex = Number(el.getAttribute('data-row-index'));
        if (Number.isInteger(rowIndex)) {
          scrollPreviewToRow(rowIndex);
        }
      });
    });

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
    const periodTitle = item.periodLabel
      ? `Отчёт за ${escapeHtml(item.periodLabel)}`
      : 'Период не указан';
    btn.innerHTML = `
      <img src="${imageUrl}" alt="" loading="lazy" />
      <div>
        <strong>${periodTitle}</strong>
        <div class="history-meta">${item.rowCount} строк · ${item.totalAmount.toLocaleString('ru-RU')} ₽ · ставка ${item.ratePerHour} ₽/ч</div>
        <div class="history-meta">Сохранено: ${date}</div>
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