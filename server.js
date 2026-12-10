import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const staticOpts = {
  dotfiles: 'ignore',
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    if (/\.(?:html|js|mjs|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
};

// Serve web asset directories
app.use('/js', express.static(path.join(__dirname, 'js'), staticOpts));
app.use('/ai', express.static(path.join(__dirname, 'ai'), staticOpts));
app.use('/assets', express.static(path.join(__dirname, 'assets'), staticOpts));

// Serve root web entry files
const rootFiles = new Set([
  'index.html',
  'styles.css',
  'styles-motion.css',
  'manifest.json',
  'sw.js',
  'icon-192.png',
  'icon-512.png',
]);

app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/:file', (req, res, next) => {
  const file = req.params.file;
  if (rootFiles.has(file)) {
    if (/\.(?:html|js|mjs|css)$/i.test(file)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
    return res.sendFile(path.join(__dirname, file));
  }
  return next();
});

app.use((_req, res) => {
  res.status(404).send('Not found');
});

app.listen(PORT, HOST, () => {
  console.log(`LeafPulse OBD web server listening on http://${HOST}:${PORT}`);
});
