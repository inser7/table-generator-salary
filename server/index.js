import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initDb,
  getSettings,
  saveSettings,
  listHistory,
  insertHistory,
  getHistoryImage,
  getHistorySource,
  clearHistory,
} from './db.js';
import { verifyParsingWithAi } from './verify.js';
import { fetchOpenRouterModels } from './openrouter-models.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(rootDir, 'data');
const port = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

initDb(dataDir);

const app = express();
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, dataDir });
});

app.get('/api/settings', (_req, res) => {
  res.json(getSettings());
});

app.put('/api/settings', (req, res) => {
  const saved = saveSettings({
    ratePerHour: req.body?.ratePerHour,
    openrouterApiKey: req.body?.openrouterApiKey,
    verifyModel: req.body?.verifyModel,
  });
  res.json(saved);
});

app.get('/api/history', (_req, res) => {
  res.json(listHistory());
});

app.get('/api/history/:id/image', (req, res) => {
  const row = getHistoryImage(req.params.id);
  if (!row?.imageBlob) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', row.imageMime || 'image/png');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(row.imageBlob);
});

app.get('/api/history/:id', (req, res) => {
  const row = getHistorySource(req.params.id);
  if (!row) {
    res.status(404).json({ message: 'Not found' });
    return;
  }
  res.json(row);
});

app.post('/api/history', (req, res) => {
  const {
    sourceText,
    ratePerHour,
    rowCount,
    totalMinutes,
    totalAmount,
    periodFrom,
    periodTo,
    periodLabel,
    imageBase64,
    imageMime,
  } = req.body ?? {};

  if (!sourceText || !imageBase64) {
    res.status(422).json({ message: 'sourceText и imageBase64 обязательны' });
    return;
  }

  const imageBuffer = Buffer.from(imageBase64, 'base64');
  const saved = insertHistory({
    sourceText,
    ratePerHour,
    rowCount,
    totalMinutes,
    totalAmount,
    periodFrom,
    periodTo,
    periodLabel,
    imageMime: imageMime || 'image/png',
    imageBuffer,
  });
  res.status(201).json(saved);
});

app.delete('/api/history', (_req, res) => {
  clearHistory();
  res.status(204).end();
});

app.get('/api/openrouter/models', async (_req, res) => {
  try {
    const settings = getSettings();
    const models = await fetchOpenRouterModels(settings.openrouterApiKey);
    res.json({ models });
  } catch (error) {
    res.status(502).json({ message: error.message || 'Failed to load models' });
  }
});

app.post('/api/verify', async (req, res) => {
  try {
    const settings = getSettings();
    const apiKey = settings.openrouterApiKey;
    const model = req.body?.verifyModel || settings.verifyModel;
    const payload = await verifyParsingWithAi({
      apiKey,
      model,
      sourceText: req.body?.sourceText,
      parsedRows: req.body?.parsedRows,
      totals: req.body?.totals,
    });
    res.json(payload);
  } catch (error) {
    res.status(502).json({ message: error.message || 'Verify failed' });
  }
});

if (isProd) {
  const distDir = path.join(rootDir, 'dist');
  app.use(express.static(distDir));
  app.get(/^\/(?!api).*/, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(port, '0.0.0.0', () => {
  // eslint-disable-next-line no-console
  console.log(`API listening on :${port} (${isProd ? 'prod' : 'dev'})`);
});