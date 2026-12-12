async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (response.status === 204) {
    return null;
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.message || `HTTP ${response.status}`);
  }
  return body;
}

export async function fetchSettings() {
  return request('/api/settings');
}

export async function saveSettingsRemote(settings) {
  return request('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({
      ratePerHour: settings.ratePerHour,
      openrouterApiKey: settings.apiKey,
      verifyModel: settings.verifyModel,
    }),
  });
}

export async function listHistory() {
  return request('/api/history');
}

export async function saveHistoryEntry(payload) {
  const base64 = await blobToBase64(payload.imageBlob);
  return request('/api/history', {
    method: 'POST',
    body: JSON.stringify({
      sourceText: payload.sourceText,
      ratePerHour: payload.ratePerHour,
      rowCount: payload.rowCount,
      totalMinutes: payload.totalMinutes,
      totalAmount: payload.totalAmount,
      periodFrom: payload.periodFrom,
      periodTo: payload.periodTo,
      periodLabel: payload.periodLabel,
      imageMime: payload.imageBlob.type || 'image/png',
      imageBase64: base64,
    }),
  });
}

export function historyImageUrl(id) {
  return `/api/history/${id}/image`;
}

export async function clearHistory() {
  await request('/api/history', { method: 'DELETE' });
}

export async function verifyParsingRemote(body) {
  return request('/api/verify', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function fetchOpenRouterModelsRemote() {
  return request('/api/openrouter/models');
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== 'string') {
        reject(new Error('Не удалось прочитать изображение'));
        return;
      }
      const comma = dataUrl.indexOf(',');
      resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}