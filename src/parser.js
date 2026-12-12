const ENTRY_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s*[-–—]\s*(.+)$/u;

/** «час», «часа», «часов» или кратко «ч» */
const HOUR_UNIT = 'ч(?:ас(?:а|ов)?)?';

/**
 * @param {string} tail
 * @returns {number} minutes
 */
export function parseDurationToMinutes(tail) {
  let normalized = tail.trim().toLowerCase().replace(/\s+/g, ' ');
  let minutes = 0;
  let matched = false;

  const clock = normalized.match(/^(\d+):(\d{1,2})$/u);
  if (clock) {
    const hours = Number(clock[1]);
    const mins = Number(clock[2]);
    if (mins >= 60) {
      throw new Error(`Не удалось разобрать длительность: «${tail}»`);
    }
    return hours * 60 + mins;
  }

  const compound = normalized.match(
    new RegExp(`^(\\d+)\\s*${HOUR_UNIT}\\s+(\\d+)\\s*мин(?:ут(?:а|ы)?)?`, 'u'),
  );
  if (compound) {
    return Number(compound[1]) * 60 + Number(compound[2]);
  }

  const fractional = normalized.match(
    new RegExp(`(\\d+[,\\.]\\d+)\\s*${HOUR_UNIT}`, 'u'),
  );
  if (fractional) {
    minutes += Math.round(Number(fractional[1].replace(',', '.')) * 60);
    matched = true;
    normalized = normalized.replace(fractional[0], '').trim();
  }

  const wholeHours = normalized.match(new RegExp(`(\\d+)\\s*${HOUR_UNIT}`, 'u'));
  if (wholeHours) {
    minutes += Number(wholeHours[1]) * 60;
    matched = true;
    normalized = normalized.replace(wholeHours[0], '').trim();
  }

  const onlyMin = normalized.match(/(\d+)\s*мин(?:ут(?:а|ы)?)?/u);
  if (onlyMin) {
    minutes += Number(onlyMin[1]);
    matched = true;
  }

  if (!matched) {
    throw new Error(`Не удалось разобрать длительность: «${tail}»`);
  }

  return minutes;
}

/**
 * @param {number} totalMinutes
 * @returns {string} H:MM for table column
 */
export function formatHoursColumn(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

/**
 * @param {string} ddMmYyyy
 * @returns {number | null}
 */
function parseRuDateParts(ddMmYyyy) {
  const match = String(ddMmYyyy).trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/u);
  if (!match) {
    return null;
  }
  const [, d, m, y] = match;
  const time = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return Number.isFinite(time) ? time : null;
}

/**
 * @param {Array<{ date: string }>} rows
 * @returns {{ periodFrom: string, periodTo: string, periodLabel: string }}
 */
export function formatReportPeriod(rows) {
  const stamps = rows
    .map((row) => ({ date: row.date, t: parseRuDateParts(row.date) }))
    .filter((entry) => entry.t != null)
    .sort((a, b) => a.t - b.t);

  if (stamps.length === 0) {
    return { periodFrom: '', periodTo: '', periodLabel: '' };
  }

  const periodFrom = stamps[0].date;
  const periodTo = stamps[stamps.length - 1].date;
  const periodLabel = periodFrom === periodTo ? periodFrom : `${periodFrom} — ${periodTo}`;

  return { periodFrom, periodTo, periodLabel };
}

/**
 * @param {number} totalMinutes
 * @returns {string}
 */
export function formatTotalDurationLabel(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) {
    return `${m} мин`;
  }
  if (m === 0) {
    return `${h} ч`;
  }
  return `${h} ч ${m} мин`;
}

/**
 * @param {string} raw
 * @returns {{ rows: Array<{ date: string, description: string, minutes: number }>, errors: string[] }}
 */
export function parseWorkLog(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  /** @type {Array<{ date: string, description: string, minutes: number }>} */
  const rows = [];
  const errors = [];

  /** @type {{ date: string, minutes: number, descriptionLines: string[] } | null} */
  let current = null;

  const flush = () => {
    if (!current) {
      return;
    }
    const description = current.descriptionLines.join('\n').trim();
    if (!description) {
      errors.push(`Пустое описание для ${current.date}`);
    }
    rows.push({
      date: current.date,
      description,
      minutes: current.minutes,
    });
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line === '') {
      continue;
    }

    const entry = line.match(ENTRY_RE);
    if (entry) {
      flush();
      const [, d, m, y, tail] = entry;
      const date = `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
      try {
        const minutes = parseDurationToMinutes(tail);
        current = { date, minutes, descriptionLines: [] };
      } catch (e) {
        errors.push(`Строка ${i + 1}: ${e.message}`);
        current = null;
      }
      continue;
    }

    if (!current) {
      errors.push(`Строка ${i + 1}: текст без предшествующей даты — «${line.slice(0, 60)}…»`);
      continue;
    }

    current.descriptionLines.push(lines[i].trimEnd());
  }

  flush();

  return { rows, errors };
}

/**
 * @param {Array<{ minutes: number }>} rows
 * @param {number} ratePerHour
 */
export function buildTableModel(rows, ratePerHour) {
  const rate = Math.max(0, Number(ratePerHour) || 0);
  let totalMinutes = 0;

  const tableRows = rows.map((row) => {
    totalMinutes += row.minutes;
    const amount = Math.round((row.minutes / 60) * rate);
    return {
      date: row.date,
      description: row.description,
      hoursLabel: formatHoursColumn(row.minutes),
      rateLabel: `${rate.toLocaleString('ru-RU')} ₽/ч`,
      amountLabel: `${amount.toLocaleString('ru-RU')} ₽`,
      minutes: row.minutes,
      amount,
    };
  });

  const totalAmount = tableRows.reduce((sum, r) => sum + r.amount, 0);

  return {
    rows: tableRows,
    totalMinutes,
    totalDurationLabel: formatTotalDurationLabel(totalMinutes),
    totalAmount,
    totalAmountLabel: `${totalAmount.toLocaleString('ru-RU')} ₽`,
    ratePerHour: rate,
  };
}