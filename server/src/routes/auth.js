import { Router } from 'express';
import { z } from 'zod';
import { Membership } from '../models/Membership.js';
import { User } from '../models/User.js';
import { writeAuditEvent } from '../services/audit.js';
import { verifyDummyPassword, verifyPassword } from '../services/password.js';
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  destroySession,
  regenerateSession,
  saveSession,
} from '../middleware/session.js';

const GENERIC_LOGIN_ERROR = 'Invalid email or password';

const loginBodySchema = z
  .object({
    email: z.string().trim().min(1).max(254).email(),
    password: z.string().min(1).max(128),
  })
  .strict();

/**
 * Create the /api/auth router.
 */
export function createAuthRouter({
  generateCsrfToken,
  loginIpLimiter,
  loginEmailLimiter,
  requireAuth,
  nodeEnv,
  idleTimeoutMs,
}) {
  const router = Router();
  const cookieOptions = buildSessionCookieOptions({ nodeEnv, idleTimeoutMs });

  router.get('/csrf', (req, res) => {
    const csrfToken = generateCsrfToken(req, res, { overwrite: true });
    res.status(200).json({ csrfToken });
  });

  router.post('/login', loginIpLimiter, loginEmailLimiter, async (req, res, next) => {
    try {
      const parsed = loginBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid input' });
      }

      const email = parsed.data.email.toLowerCase();
      const { password } = parsed.data;

      const user = await User.findOne({ email }).select('+passwordHash');

      // Always verify a hash first so response timing does not reveal account existence.
      const passwordValid = user
        ? await verifyPassword(user.passwordHash, password)
        : await verifyDummyPassword(password);

      if (!user || !passwordValid) {
        await writeAuditEvent({
          action: 'auth.login_failure',
          actor: user?._id,
          metadata: {
            category: user ? 'invalid_credentials' : 'unknown_account',
          },
        });
        return res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      }

      if (user.active !== true) {
        await writeAuditEvent({
          action: 'auth.login_failure',
          actor: user._id,
          metadata: { category: 'inactive_user' },
        });
        return res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      }

      const memberships = await Membership.find({ user: user._id, active: true })
        .sort({ createdAt: 1 })
        .populate('institute');

      const activeMembership = memberships.find(
        (membership) => membership.institute && membership.institute.active === true
      );

      if (!activeMembership) {
        await writeAuditEvent({
          action: 'auth.login_failure',
          actor: user._id,
          metadata: { category: 'no_active_membership' },
        });
        return res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      }

      await regenerateSession(req);
      req.session.userId = String(user._id);
      req.session.membershipId = String(activeMembership._id);
      req.session.issuedAt = Date.now();
      await saveSession(req);

      await writeAuditEvent({
        institute: activeMembership.institute._id,
        actor: user._id,
        action: 'auth.login_success',
        metadata: {
          membershipId: String(activeMembership._id),
          role: activeMembership.role,
        },
      });

      return res.status(200).json({
        id: String(user._id),
        email: user.email,
        institute: activeMembership.institute.name,
        role: activeMembership.role,
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const userId = req.session?.userId;
      const membershipId = req.session?.membershipId;

      if (userId) {
        let instituteId;
        if (membershipId) {
          const membership = await Membership.findById(membershipId).select('institute').lean();
          instituteId = membership?.institute;
        }
        await writeAuditEvent({
          institute: instituteId,
          actor: userId,
          action: 'auth.logout',
          metadata: membershipId ? { membershipId: String(membershipId) } : {},
        });
      }

      await destroySession(req);
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: cookieOptions.httpOnly,
        sameSite: cookieOptions.sameSite,
        secure: cookieOptions.secure,
        path: cookieOptions.path,
      });

      return res.status(200).json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    return res.status(200).json({
      id: req.auth.userId,
      email: req.auth.email,
      institute: req.auth.instituteName,
      role: req.auth.role,
    });
  });

  return router;
}
