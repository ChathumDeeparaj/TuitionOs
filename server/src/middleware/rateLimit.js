import { rateLimit } from 'express-rate-limit';

export const DEFAULT_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_LOGIN_IP_MAX = 20;
export const DEFAULT_LOGIN_EMAIL_MAX = 10;

/**
 * Create rate limiters for POST /api/auth/login keyed separately by IP and normalized email.
 * Note: Uses the default in-memory store, which resets on process restart and suits a single instance.
 */
export function createLoginRateLimiters({
  windowMs = DEFAULT_LOGIN_WINDOW_MS,
  ipMax = DEFAULT_LOGIN_IP_MAX,
  emailMax = DEFAULT_LOGIN_EMAIL_MAX,
} = {}) {
  const message = { error: 'Too many login attempts. Please try again later.' };

  const loginIpLimiter = rateLimit({
    windowMs,
    limit: ipMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message,
  });

  const loginEmailLimiter = rateLimit({
    windowMs,
    limit: emailMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => typeof req.body?.email !== 'string' || req.body.email.trim().length === 0,
    keyGenerator: (req) => req.body.email.trim().toLowerCase(),
    message,
  });

  return { loginIpLimiter, loginEmailLimiter };
}
