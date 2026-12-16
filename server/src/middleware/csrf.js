import { doubleCsrf } from 'csrf-csrf';

/**
 * Configure Double Submit Cookie CSRF protection using csrf-csrf.
 * Bound to the authenticated session ID, or 'anonymous' prior to login.
 * @param {{ csrfSecret: string, nodeEnv: string }} options
 */
export function createCsrfProtection({ csrfSecret, nodeEnv }) {
  const isProd = nodeEnv === 'production';

  return doubleCsrf({
    getSecret: () => csrfSecret,
    getSessionIdentifier: (req) => (req.session?.userId ? req.session.id : 'anonymous'),
    cookieName: isProd ? '__Host-tuitionos.csrf' : 'tuitionos.csrf',
    cookieOptions: {
      sameSite: 'lax',
      path: '/',
      secure: isProd,
      httpOnly: true,
    },
    size: 32,
    ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
    getCsrfTokenFromRequest: (req) => req.headers['x-csrf-token'],
  });
}
