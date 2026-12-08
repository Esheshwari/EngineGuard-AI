import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiApp, logError, logInfo } from './server/app';
import { initializeDatabase, IS_POSTGRES } from './server/db';
import { ensureSampleBenchmarkLoaded } from './server/pipeline';

async function startServer() {
  await initializeDatabase();
  await ensureSampleBenchmarkLoaded();
  logInfo('database_initialized', { engine: IS_POSTGRES ? 'postgresql' : 'sqlite' });

  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist', 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    logInfo('server_listening', { port: PORT });
  });
}

startServer().catch((err) => {
  logError('server_startup_fatal', err);
  process.exit(1);
});
