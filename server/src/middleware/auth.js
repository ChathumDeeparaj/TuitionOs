import { Institute } from '../models/Institute.js';
import { Membership } from '../models/Membership.js';
import { User } from '../models/User.js';
import {
  DEFAULT_ABSOLUTE_TIMEOUT_MS,
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  destroySession,
} from './session.js';

async function clearExpiredSession(req, res, cookieOptions) {
  try {
    await destroySession(req);
  } catch {
    // Ignore store errors when clearing an invalid session.
  }
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: cookieOptions.httpOnly,
    sameSite: cookieOptions.sameSite,
    secure: cookieOptions.secure,
    path: cookieOptions.path,
  });
}

/**
 * Require an active authenticated session, enforce idle and absolute expiry,
 * and re-validate from MongoDB that user, membership, and institute remain active.
 */
export function createRequireAuth({
  nodeEnv,
  idleTimeoutMs,
  absoluteTimeoutMs = DEFAULT_ABSOLUTE_TIMEOUT_MS,
}) {
  const cookieOptions = buildSessionCookieOptions({ nodeEnv, idleTimeoutMs });

  return async function requireAuth(req, res, next) {
    try {
      const userId = req.session?.userId;
      const membershipId = req.session?.membershipId;
      const issuedAt = req.session?.issuedAt;

      if (!userId || !membershipId || typeof issuedAt !== 'number') {
        return res.status(401).json({ error: 'Authentication required' });
      }

      const now = Date.now();
      const cookieExpires = req.session.cookie?.expires
        ? new Date(req.session.cookie.expires).getTime()
        : null;

      if (cookieExpires !== null && now > cookieExpires) {
        await clearExpiredSession(req, res, cookieOptions);
        return res.status(401).json({ error: 'Authentication required' });
      }

      if (now - issuedAt > absoluteTimeoutMs) {
        await clearExpiredSession(req, res, cookieOptions);
        return res.status(401).json({ error: 'Authentication required' });
      }

      const [user, membership] = await Promise.all([
        User.findById(userId).lean(),
        Membership.findById(membershipId).lean(),
      ]);

      if (
        !user ||
        user.active !== true ||
        !membership ||
        membership.active !== true ||
        String(membership.user) !== String(user._id)
      ) {
        await clearExpiredSession(req, res, cookieOptions);
        return res.status(401).json({ error: 'Authentication required' });
      }

      const institute = await Institute.findById(membership.institute).lean();
      if (!institute || institute.active !== true) {
        await clearExpiredSession(req, res, cookieOptions);
        return res.status(401).json({ error: 'Authentication required' });
      }

      req.auth = {
        userId: String(user._id),
        email: user.email,
        membershipId: String(membership._id),
        instituteId: String(institute._id),
        instituteName: institute.name,
        role: membership.role,
      };

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
