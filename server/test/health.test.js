import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { parseEnv } from '../src/config/env.js';

const TEST_SESSION_SECRET = 'test-session-secret-that-is-over-32-chars-long';
const TEST_CSRF_SECRET = 'test-csrf-secret-that-is-different-and-over-32-chars';

describe('TuitionOS API smoke tests', () => {
  let replSet;
  let app;
  const clientOrigin = 'http://localhost:5173';

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
    });
    await connectDb(replSet.getUri());
    app = createApp({
      clientOrigin,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      mongoUri: replSet.getUri(),
    });
    await app.locals.sessionStore?.collectionP;
  });

  afterAll(async () => {
    await disconnectDb();
    if (replSet) {
      await replSet.stop();
    }
  });

  it('connects to a MongoDB replica set that supports transactions', async () => {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const result = await mongoose.connection.db.admin().ping();
        expect(result.ok).toBe(1);
      });
    } finally {
      await session.endSession();
    }
  });

  it('GET /api/health returns connected status without leaking internal details', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      api: 'ok',
      db: 'connected',
    });
    expect(Object.keys(res.body).sort()).toEqual(['api', 'db']);
  });

  it('enforces the CORS allowlist', async () => {
    const allowedRes = await request(app)
      .get('/api/health')
      .set('Origin', clientOrigin);
    expect(allowedRes.headers['access-control-allow-origin']).toBe(clientOrigin);

    const blockedRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted.example.com');
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('GET /api/health reports disconnected when database is disconnected', async () => {
    await disconnectDb();
    try {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(503);
      expect(res.body).toEqual({
        api: 'ok',
        db: 'disconnected',
      });
    } finally {
      await connectDb(replSet.getUri());
    }
  });

  it('validates environment variables with Zod including SESSION_SECRET, CSRF_SECRET, and TRUST_PROXY', () => {
    const valid = parseEnv({
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/tuitionos_dev',
      SESSION_SECRET: TEST_SESSION_SECRET,
      CSRF_SECRET: TEST_CSRF_SECRET,
    });
    expect(valid.PORT).toBe(4000);
    expect(valid.CLIENT_ORIGIN).toBe('http://localhost:5173');
    expect(valid.NODE_ENV).toBe('development');
    expect(valid.TRUST_PROXY).toBe(false);

    const withProxy = parseEnv({
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/tuitionos_dev',
      SESSION_SECRET: TEST_SESSION_SECRET,
      CSRF_SECRET: TEST_CSRF_SECRET,
      TRUST_PROXY: '1',
    });
    expect(withProxy.TRUST_PROXY).toBe(1);

    expect(() => parseEnv({})).toThrow(/MONGODB_URI/);
    expect(() =>
      parseEnv({
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/tuitionos_dev',
        SESSION_SECRET: 'too-short',
        CSRF_SECRET: TEST_CSRF_SECRET,
      })
    ).toThrow(/SESSION_SECRET/);
    expect(() =>
      parseEnv({
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/tuitionos_dev',
        SESSION_SECRET: TEST_SESSION_SECRET,
      })
    ).toThrow(/CSRF_SECRET/);
    expect(() =>
      parseEnv({
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/tuitionos_dev',
        SESSION_SECRET: TEST_SESSION_SECRET,
        CSRF_SECRET: TEST_SESSION_SECRET,
      })
    ).toThrow(/CSRF_SECRET must be different from SESSION_SECRET/);
  });
});
