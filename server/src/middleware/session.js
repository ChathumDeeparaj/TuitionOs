import MongoStore from 'connect-mongo';
import session from 'express-session';
import mongoose from 'mongoose';

export const SESSION_COOKIE_NAME = 'tuitionos.sid';
export const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const DEFAULT_ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 hours

/**
 * Build cookie options shared by session middleware and clearCookie.
 * @param {{ nodeEnv: string, idleTimeoutMs: number }} options
 */
export function buildSessionCookieOptions({ nodeEnv, idleTimeoutMs }) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: nodeEnv === 'production',
    path: '/',
    maxAge: idleTimeoutMs,
  };
}

/**
 * Create a Mongo-backed express-session store.
 * Reuses the active Mongoose MongoClient when connected, or connects via mongoUri.
 * @param {{ mongoUri?: string, idleTimeoutMs?: number }} options
 */
export function createSessionStore({ mongoUri, idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS } = {}) {
  const ttl = Math.max(1, Math.ceil(idleTimeoutMs / 1000));
  if (mongoose.connection.readyState === 1) {
    return MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'sessions',
      ttl,
      autoRemove: 'native',
    });
  }
  if (!mongoUri) {
    throw new Error('Cannot create Mongo session store without a connected Mongoose client or mongoUri');
  }
  return MongoStore.create({
    mongoUrl: mongoUri,
    collectionName: 'sessions',
    ttl,
    autoRemove: 'native',
  });
}

/**
 * Create the express-session middleware backed by MongoDB.
 */
export function createSessionMiddleware({
  sessionSecret,
  nodeEnv,
  store,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
}) {
  return session({
    name: SESSION_COOKIE_NAME,
    secret: sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: buildSessionCookieOptions({ nodeEnv, idleTimeoutMs }),
  });
}

/**
 * Regenerate the session ID to prevent session fixation.
 * @param {import('express').Request} req
 */
export function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

/**
 * Persist session modifications to the backing store before sending the response.
 * @param {import('express').Request} req
 */
export function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

/**
 * Destroy the session in the backing store.
 * @param {import('express').Request} req
 */
export function destroySession(req) {
  return new Promise((resolve, reject) => {
    if (!req.session) {
      resolve();
      return;
    }
    req.session.destroy((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}
