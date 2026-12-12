/**
 * @param {ReturnType<import('./parser.js').buildTableModel>} model
 * @param {{ highlightRowIndexes?: Set<number> | number[], highlightTotals?: boolean }} [opts]
 */
export function renderTableHtml(model, opts) {
  const highlightRows = new Set(opts?.highlightRowIndexes ?? []);
  const body = model.rows
    .map(
      (row, index) => `
    <tr class="${index % 2 === 0 ? 'row-even' : 'row-odd'}${highlightRows.has(index) ? ' row-verify-issue' : ''}" data-row-index="${index}">
      <td class="col-date">${escapeHtml(row.date)}</td>
      <td class="col-desc">${escapeHtml(row.description)}</td>
      <td class="col-hours">${escapeHtml(row.hoursLabel)}</td>
      <td class="col-rate">${escapeHtml(row.rateLabel)}</td>
      <td class="col-amount">${escapeHtml(row.amountLabel)}</td>
    </tr>`,
    )
    .join('');

  return `
    <div class="report-sheet" id="report-capture-root">
      <table class="report-table">
        <colgroup>
          <col class="col-date" />
          <col class="col-desc" />
          <col class="col-hours" />
          <col class="col-rate" />
          <col class="col-amount" />
        </colgroup>
        <thead>
          <tr>
            <th class="col-date">Дата</th>
            <th class="col-desc">Работа / Описание</th>
            <th class="col-hours">Часы</th>
            <th class="col-rate">Ставка</th>
            <th class="col-amount">Сумма (₽)</th>
          </tr>
        </thead>
        <tbody>
          ${body}
        </tbody>
        <tfoot>
          <tr class="${opts?.highlightTotals ? 'row-verify-issue' : ''}">
            <td colspan="2" class="total-label">Итого:</td>
            <td class="col-hours">${escapeHtml(model.totalDurationLabel)}</td>
            <td class="col-rate"></td>
            <td class="col-amount">${escapeHtml(model.totalAmountLabel)}</td>
          </tr>
        </tfoot>
      </table>
      <p class="rate-footnote">Ставка: ${escapeHtml(model.ratePerHour.toLocaleString('ru-RU'))} ₽/час</p>
    </div>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}