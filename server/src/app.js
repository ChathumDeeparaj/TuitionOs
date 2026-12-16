import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createRequireAuth } from './middleware/auth.js';
import { createCsrfProtection } from './middleware/csrf.js';
import { createLoginRateLimiters } from './middleware/rateLimit.js';
import { rejectUnsafeKeys } from './middleware/rejectUnsafeKeys.js';
import {
  DEFAULT_ABSOLUTE_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  createSessionMiddleware,
  createSessionStore,
} from './middleware/session.js';
import { createAuthRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';

/**
 * Build the Express application instance without binding a port.
 */
export function createApp({
  clientOrigin,
  sessionSecret,
  csrfSecret,
  nodeEnv = 'development',
  trustProxy = false,
  mongoUri,
  sessionStore,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
  absoluteTimeoutMs = DEFAULT_ABSOLUTE_TIMEOUT_MS,
  rateLimit: rateLimitOptions,
}) {
  const app = express();
  const allowedOrigins = clientOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(rejectUnsafeKeys);

  const store = sessionStore ?? createSessionStore({ mongoUri, idleTimeoutMs });
  app.locals.sessionStore = store;

  app.use(
    createSessionMiddleware({
      sessionSecret,
      nodeEnv,
      store,
      idleTimeoutMs,
    })
  );
  // Register cookie-parser after express-session per csrf-csrf guidance.
  app.use(cookieParser());

  const { invalidCsrfTokenError, generateCsrfToken, doubleCsrfProtection } = createCsrfProtection({
    csrfSecret,
    nodeEnv,
  });

  const { loginIpLimiter, loginEmailLimiter } = createLoginRateLimiters(rateLimitOptions);
  const requireAuth = createRequireAuth({
    nodeEnv,
    idleTimeoutMs,
    absoluteTimeoutMs,
  });

  const apiRouter = express.Router();
  apiRouter.use(doubleCsrfProtection);

  // Public routes: /api/health and /api/auth/*
  apiRouter.use('/health', healthRouter);
  apiRouter.use(
    '/auth',
    createAuthRouter({
      generateCsrfToken,
      loginIpLimiter,
      loginEmailLimiter,
      requireAuth,
      nodeEnv,
      idleTimeoutMs,
    })
  );

  // Deny by default: every other /api route requires an active authenticated session.
  apiRouter.use(requireAuth);

  app.use('/api', apiRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err, _req, res, _next) => {
    if (err === invalidCsrfTokenError || err?.code === 'EBADCSRFTOKEN') {
      return res.status(403).json({ error: 'Invalid CSRF token' });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
