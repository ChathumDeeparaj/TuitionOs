import { Router } from 'express';
import { getDbStatus } from '../config/db.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const db = getDbStatus();
  const statusCode = db === 'connected' ? 200 : 503;

  res.status(statusCode).json({
    api: 'ok',
    db,
  });
});
