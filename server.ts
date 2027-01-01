import path from 'node:path';
import express from 'express';
import { env } from './server/config/env.js';
import { ensureStoreReady, initStore } from './server/db/store.js';
import { apiRouter } from './server/routes/api.js';
import { sanitizeBodyMiddleware } from './server/utils/security.js';
import { getStorageMode } from './server/utils/storage.js';

async function startServer() {
  const mode = await initStore();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use('/api/uploads/project-asset', express.json({ limit: '15mb' }));
  app.use('/api/uploads/kyc-doc', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(sanitizeBodyMiddleware);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'DealKarta',
      db_mode: mode,
      storage_mode: getStorageMode(),
    });
  });

  app.use('/api', async (_req, res, next) => {
    try {
      await ensureStoreReady();
      next();
    } catch (error) {
      console.error('[DealKarta] Database initialization error:', error);
      res.status(503).json({ error: 'Database temporarily unavailable. Please try again.' });
    }
  });

  app.use('/api', apiRouter);

  if (env.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-dev-hmr-websocket',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middleware mode */'
                )
                .replace(
                  'throw new SendBeforeConnectError("send was called before connect");',
                  'return;'
                );
            }
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const setNoCacheHeaders = (res: express.Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base.startsWith('workbox-')
          ) {
            setNoCacheHeaders(res);
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      setNoCacheHeaders(res);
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
