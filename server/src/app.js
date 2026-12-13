import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { healthRouter } from './routes/health.js';

/**
 * Build the Express application instance without binding a port.
 * @param {{ clientOrigin: string }} options
 */
export function createApp({ clientOrigin }) {
  const app = express();
  const allowedOrigins = clientOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));

  const apiRouter = express.Router();
  apiRouter.use('/health', healthRouter);

  app.use('/api', apiRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((_err, _req, res, _next) => {
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
