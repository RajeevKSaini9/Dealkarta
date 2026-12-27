import path from 'node:path';
import express from 'express';
import { env } from './server/config/env.js';
import { initStore } from './server/db/store.js';
import { apiRouter } from './server/routes/api.js';
import { sanitizeBodyMiddleware } from './server/utils/security.js';

async function startServer() {
  const mode = await initStore();
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(sanitizeBodyMiddleware);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'DealKarta', db_mode: mode });
  });

  app.use('/api', apiRouter);

  if (env.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(env.port, '0.0.0.0', () => {
    console.log(`DealKarta server listening on http://localhost:${env.port} (${mode})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DealKarta server:', err);
  process.exit(1);
});
