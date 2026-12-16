import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { AuditEvent } from '../src/models/AuditEvent.js';
import { Institute } from '../src/models/Institute.js';
import { Membership } from '../src/models/Membership.js';
import { User } from '../src/models/User.js';
import { hashPassword } from '../src/services/password.js';

const CLIENT_ORIGIN = 'http://localhost:5173';
const TEST_SESSION_SECRET = 'test-session-secret-with-32-plus-characters-alpha';
const TEST_CSRF_SECRET = 'test-csrf-secret-with-32-plus-characters-beta';
const VALID_PASSWORD = 'fictional-owner-passphrase';

function extractCookieValue(setCookieHeaders, cookieName) {
  const header = (setCookieHeaders || []).find((entry) => entry.startsWith(`${cookieName}=`));
  if (!header) {
    return null;
  }
  return header.split(';')[0].slice(cookieName.length + 1);
}

async function fetchCsrfToken(agent) {
  const res = await agent.get('/api/auth/csrf');
  expect(res.status).toBe(200);
  expect(typeof res.body.csrfToken).toBe('string');
  return res.body.csrfToken;
}

describe('Authentication, sessions, CSRF, and audit logging', () => {
  let replSet;
  let app;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
    });
    await connectDb(replSet.getUri());
    app = createApp({
      clientOrigin: CLIENT_ORIGIN,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      nodeEnv: 'development',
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

  beforeEach(async () => {
    await Promise.all([
      Institute.deleteMany({}),
      User.deleteMany({}),
      Membership.deleteMany({}),
      AuditEvent.deleteMany({}),
      mongoose.connection.db.collection('sessions').deleteMany({}),
    ]);
  });

  async function seedActiveOwner({
    instituteName = 'Nugegoda Demo Academy',
    email = 'owner@example.test',
    password = VALID_PASSWORD,
    userActive = true,
    membershipActive = true,
    instituteActive = true,
    role = 'owner',
  } = {}) {
    const institute = await Institute.create({
      name: instituteName,
      active: instituteActive,
    });
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      active: userActive,
    });
    const membership = await Membership.create({
      institute: institute._id,
      user: user._id,
      role,
      active: membershipActive,
    });
    return { institute, user, membership };
  }

  it('logs in successfully, returns safe /me payload, and stores minimal session fields', async () => {
    const { institute, user, membership } = await seedActiveOwner();
    const agent = request.agent(app);
    const csrfToken = await fetchCsrfToken(agent);

    const loginRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrfToken)
      .send({ email: 'OWNER@example.test', password: VALID_PASSWORD });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body).toEqual({
      id: String(user._id),
      email: 'owner@example.test',
      institute: institute.name,
      role: 'owner',
    });
    expect(loginRes.body.passwordHash).toBeUndefined();

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body).toEqual({
      id: String(user._id),
      email: 'owner@example.test',
      institute: 'Nugegoda Demo Academy',
      role: 'owner',
    });
    expect(Object.keys(meRes.body).sort()).toEqual(['email', 'id', 'institute', 'role']);

    const sessionDocs = await mongoose.connection.db.collection('sessions').find({}).toArray();
    expect(sessionDocs).toHaveLength(1);
    const storedSession = JSON.parse(sessionDocs[0].session);
    expect(Object.keys(storedSession).sort()).toEqual([
      'cookie',
      'issuedAt',
      'membershipId',
      'userId',
    ]);
    expect(storedSession.userId).toBe(String(user._id));
    expect(storedSession.membershipId).toBe(String(membership._id));
    expect(typeof storedSession.issuedAt).toBe('number');
  });

  it('returns identical generic 401 responses for wrong password, unknown email, inactive user, and inactive membership', async () => {
    await seedActiveOwner({ email: 'active@example.test' });
    await seedActiveOwner({ email: 'inactive-user@example.test', userActive: false });
    await seedActiveOwner({ email: 'inactive-member@example.test', membershipActive: false });
    await seedActiveOwner({ email: 'inactive-inst@example.test', instituteActive: false });

    const attemptLogin = async (email, password) => {
      const agent = request.agent(app);
      const csrf = await fetchCsrfToken(agent);
      return agent
        .post('/api/auth/login')
        .set('x-csrf-token', csrf)
        .send({ email, password });
    };

    const wrongPass = await attemptLogin('active@example.test', 'wrong-password-1234');
    const unknownEmail = await attemptLogin('missing@example.test', 'wrong-password-1234');
    const inactiveUser = await attemptLogin('inactive-user@example.test', VALID_PASSWORD);
    const inactiveMember = await attemptLogin('inactive-member@example.test', VALID_PASSWORD);
    const inactiveInst = await attemptLogin('inactive-inst@example.test', VALID_PASSWORD);

    for (const res of [wrongPass, unknownEmail, inactiveUser, inactiveMember, inactiveInst]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'Invalid email or password' });
    }

    // Verify password check runs before user active flag check: wrong password on an
    // inactive user must record invalid_credentials, not inactive_user.
    await attemptLogin('inactive-user@example.test', 'wrong-password-1234');
    const latestEvent = await AuditEvent.findOne({}).sort({ createdAt: -1 }).lean();
    expect(latestEvent.action).toBe('auth.login_failure');
    expect(latestEvent.metadata.category).toBe('invalid_credentials');
  });

  it('re-validates active user, membership, and institute on every authenticated request', async () => {
    const { user, membership, institute } = await seedActiveOwner();

    const loginAndCheck = async () => {
      const agent = request.agent(app);
      const csrf = await fetchCsrfToken(agent);
      const loginRes = await agent
        .post('/api/auth/login')
        .set('x-csrf-token', csrf)
        .send({ email: user.email, password: VALID_PASSWORD });
      expect(loginRes.status).toBe(200);
      return agent;
    };

    // Deactivate user mid-session -> /me and any non-public /api route must return 401
    const agent1 = await loginAndCheck();
    await User.updateOne({ _id: user._id }, { $set: { active: false } });
    expect((await agent1.get('/api/auth/me')).status).toBe(401);
    expect((await agent1.get('/api/students')).status).toBe(401);

    // Re-activate user, deactivate membership mid-session
    await User.updateOne({ _id: user._id }, { $set: { active: true } });
    const agent2 = await loginAndCheck();
    await Membership.updateOne({ _id: membership._id }, { $set: { active: false } });
    expect((await agent2.get('/api/students')).status).toBe(401);
    expect((await agent2.get('/api/auth/me')).status).toBe(401);

    // Re-activate membership, deactivate institute mid-session
    await Membership.updateOne({ _id: membership._id }, { $set: { active: true } });
    const agent3 = await loginAndCheck();
    await Institute.updateOne({ _id: institute._id }, { $set: { active: false } });
    expect((await agent3.get('/api/auth/me')).status).toBe(401);
  });

  it('rejects NoSQL operator injection and dotted keys in body, query, and params', async () => {
    const agent = request.agent(app);
    const csrf = await fetchCsrfToken(agent);

    const operatorRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: { $ne: null }, password: VALID_PASSWORD });
    expect(operatorRes.status).toBe(400);

    const nestedObjRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: { nested: 'value' }, password: VALID_PASSWORD });
    expect(nestedObjRes.status).toBe(400);

    const dottedBodyRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ 'user.email': 'owner@example.test', password: VALID_PASSWORD });
    expect(dottedBodyRes.status).toBe(400);

    const queryInjectionRes = await request(app).get('/api/health?filter[$ne]=1');
    expect(queryInjectionRes.status).toBe(400);

    const queryDotRes = await request(app).get('/api/health?user.role=owner');
    expect(queryDotRes.status).toBe(400);
  });

  it('regenerates the session ID on login to prevent session fixation', async () => {
    await seedActiveOwner();
    const agent = request.agent(app);

    const csrf1 = await fetchCsrfToken(agent);
    const firstLogin = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf1)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(firstLogin.status).toBe(200);
    const sid1 = extractCookieValue(firstLogin.headers['set-cookie'], 'tuitionos.sid');
    expect(sid1).toBeTruthy();

    const csrf2 = await fetchCsrfToken(agent);
    const secondLogin = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf2)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(secondLogin.status).toBe(200);
    const sid2 = extractCookieValue(secondLogin.headers['set-cookie'], 'tuitionos.sid');
    expect(sid2).toBeTruthy();
    expect(sid2).not.toBe(sid1);

    // Old session ID must no longer exist or authenticate.
    const oldSessionRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `tuitionos.sid=${sid1}`);
    expect(oldSessionRes.status).toBe(401);
  });

  it('destroys the session on logout and invalidates the old session cookie', async () => {
    await seedActiveOwner();
    const agent = request.agent(app);

    const loginCsrf = await fetchCsrfToken(agent);
    const loginRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', loginCsrf)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(loginRes.status).toBe(200);
    const sid = extractCookieValue(loginRes.headers['set-cookie'], 'tuitionos.sid');

    // Old pre-login CSRF token must be rejected after login rotation.
    const staleLogoutRes = await agent
      .post('/api/auth/logout')
      .set('x-csrf-token', loginCsrf);
    expect(staleLogoutRes.status).toBe(403);

    // Fresh CSRF token succeeds for logout.
    const logoutCsrf = await fetchCsrfToken(agent);
    const logoutRes = await agent
      .post('/api/auth/logout')
      .set('x-csrf-token', logoutCsrf);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body).toEqual({ ok: true });

    const meAfterLogout = await agent.get('/api/auth/me');
    expect(meAfterLogout.status).toBe(401);

    const replayOldCookie = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `tuitionos.sid=${sid}`);
    expect(replayOldCookie.status).toBe(401);

    const remainingSessions = await mongoose.connection.db.collection('sessions').countDocuments();
    expect(remainingSessions).toBe(0);
  });

  it('rejects missing or invalid CSRF tokens on state-changing routes', async () => {
    await seedActiveOwner();

    const noCsrfLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(noCsrfLogin.status).toBe(403);

    const agent = request.agent(app);
    await fetchCsrfToken(agent);
    const badHeaderLogin = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', 'tampered-token')
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(badHeaderLogin.status).toBe(403);

    const noCsrfLogout = await agent.post('/api/auth/logout');
    expect(noCsrfLogout.status).toBe(403);
  });

  it('triggers login rate limits by email and by IP', async () => {
    await seedActiveOwner({ email: 'target@example.test' });

    const rateLimitedApp = createApp({
      clientOrigin: CLIENT_ORIGIN,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      sessionStore: app.locals.sessionStore,
      rateLimit: { windowMs: 60_000, ipMax: 5, emailMax: 2 },
    });

    const agent = request.agent(rateLimitedApp);
    const csrf = await fetchCsrfToken(agent);

    // 2 attempts for target@example.test allowed by emailMax=2, 3rd returns 429
    const r1 = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'target@example.test', password: 'wrong-password-1234' });
    const r2 = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'target@example.test', password: 'wrong-password-1234' });
    const r3 = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'target@example.test', password: 'wrong-password-1234' });

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(429);

    // Different emails still count toward ipMax=5 (3 requests already sent above)
    const r4 = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'other1@example.test', password: 'wrong-password-1234' });
    const r5 = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'other2@example.test', password: 'wrong-password-1234' });
    const r6 = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'other3@example.test', password: 'wrong-password-1234' });

    expect(r4.status).toBe(401);
    expect(r5.status).toBe(401);
    expect(r6.status).toBe(429);
  });

  it('sets expected cookie flags in development and production', async () => {
    await seedActiveOwner();

    // Development cookie flags
    const devAgent = request.agent(app);
    const devCsrf = await fetchCsrfToken(devAgent);
    const devLogin = await devAgent
      .post('/api/auth/login')
      .set('x-csrf-token', devCsrf)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });

    const devSidCookie = devLogin.headers['set-cookie'].find((c) => c.startsWith('tuitionos.sid='));
    expect(devSidCookie).toContain('HttpOnly');
    expect(devSidCookie).toContain('SameSite=Lax');
    expect(devSidCookie).not.toContain('Secure');

    // Production cookie flags (behind 1 TLS proxy hop)
    const prodApp = createApp({
      clientOrigin: CLIENT_ORIGIN,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      nodeEnv: 'production',
      trustProxy: 1,
      sessionStore: app.locals.sessionStore,
    });

    const csrfRes = await request(prodApp)
      .get('/api/auth/csrf')
      .set('X-Forwarded-Proto', 'https');
    expect(csrfRes.status).toBe(200);
    const prodCsrfCookie = csrfRes.headers['set-cookie'].find((c) =>
      c.startsWith('__Host-tuitionos.csrf=')
    );
    expect(prodCsrfCookie).toContain('HttpOnly');
    expect(prodCsrfCookie).toContain('SameSite=Lax');
    expect(prodCsrfCookie).toContain('Secure');
    expect(prodCsrfCookie).toContain('Path=/');

    const csrfCookiePair = prodCsrfCookie.split(';')[0];
    const prodLogin = await request(prodApp)
      .post('/api/auth/login')
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', csrfCookiePair)
      .set('x-csrf-token', csrfRes.body.csrfToken)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });

    expect(prodLogin.status).toBe(200);
    const prodSidCookie = prodLogin.headers['set-cookie'].find((c) =>
      c.startsWith('tuitionos.sid=')
    );
    expect(prodSidCookie).toContain('HttpOnly');
    expect(prodSidCookie).toContain('SameSite=Lax');
    expect(prodSidCookie).toContain('Secure');
    expect(prodSidCookie).toContain('Path=/');
  });

  it('enforces idle and absolute session expiry on authenticated requests', async () => {
    await seedActiveOwner();

    const idleApp = createApp({
      clientOrigin: CLIENT_ORIGIN,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      sessionStore: app.locals.sessionStore,
      idleTimeoutMs: 120,
      absoluteTimeoutMs: 5000,
    });
    const idleAgent = request.agent(idleApp);
    const idleCsrf = await fetchCsrfToken(idleAgent);
    const idleLogin = await idleAgent
      .post('/api/auth/login')
      .set('x-csrf-token', idleCsrf)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(idleLogin.status).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 180));
    const expiredMe = await idleAgent.get('/api/auth/me');
    expect(expiredMe.status).toBe(401);

    const absoluteApp = createApp({
      clientOrigin: CLIENT_ORIGIN,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      sessionStore: app.locals.sessionStore,
      idleTimeoutMs: 2000,
      absoluteTimeoutMs: 180,
    });
    const absAgent = request.agent(absoluteApp);
    const absCsrf = await fetchCsrfToken(absAgent);
    const absLogin = await absAgent
      .post('/api/auth/login')
      .set('x-csrf-token', absCsrf)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    expect(absLogin.status).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await absAgent.get('/api/auth/me')).status).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 140));
    expect((await absAgent.get('/api/auth/me')).status).toBe(401);
  });

  it('requires authentication by default for every non-public /api route', async () => {
    await seedActiveOwner();

    const anonGet = await request(app).get('/api/students');
    expect(anonGet.status).toBe(401);

    const anonAgent = request.agent(app);
    const anonCsrf = await fetchCsrfToken(anonAgent);
    const anonPost = await anonAgent
      .post('/api/students')
      .set('x-csrf-token', anonCsrf)
      .send({ name: 'Test' });
    expect(anonPost.status).toBe(401);

    // Authenticated request passes the auth guard and reaches 404.
    const authAgent = request.agent(app);
    const authCsrf = await fetchCsrfToken(authAgent);
    await authAgent
      .post('/api/auth/login')
      .set('x-csrf-token', authCsrf)
      .send({ email: 'owner@example.test', password: VALID_PASSWORD });
    const authedUnknownRoute = await authAgent.get('/api/students');
    expect(authedUnknownRoute.status).toBe(404);
  });

  it('writes AuditEvent records for login success, login failure, and logout without secrets or submitted email', async () => {
    const { user } = await seedActiveOwner();
    const auditApp = createApp({
      clientOrigin: CLIENT_ORIGIN,
      sessionSecret: TEST_SESSION_SECRET,
      csrfSecret: TEST_CSRF_SECRET,
      nodeEnv: 'development',
      sessionStore: app.locals.sessionStore,
    });

    const agent = request.agent(auditApp);
    const csrf1 = await fetchCsrfToken(agent);
    const unknownRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf1)
      .send({ email: 'unknown@example.test', password: VALID_PASSWORD });
    expect(unknownRes.status).toBe(401);

    const wrongPassRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf1)
      .send({ email: user.email, password: 'wrong-password-1234' });
    expect(wrongPassRes.status).toBe(401);

    const successRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf1)
      .send({ email: user.email, password: VALID_PASSWORD });
    expect(successRes.status).toBe(200);

    const csrf2 = await fetchCsrfToken(agent);
    const logoutRes = await agent.post('/api/auth/logout').set('x-csrf-token', csrf2);
    expect(logoutRes.status).toBe(200);

    const events = await AuditEvent.find({}).sort({ createdAt: 1 }).lean();
    expect(events.map((e) => e.action)).toEqual([
      'auth.login_failure',
      'auth.login_failure',
      'auth.login_success',
      'auth.logout',
    ]);

    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain(VALID_PASSWORD);
    expect(serialized).not.toContain('wrong-password-1234');
    expect(serialized).not.toContain('unknown@example.test');
    expect(serialized).not.toContain(user.email);

    expect(events[0].actor).toBeUndefined();
    expect(events[0].metadata).toEqual({ category: 'unknown_account' });
    expect(String(events[1].actor)).toBe(String(user._id));
    expect(events[1].metadata).toEqual({ category: 'invalid_credentials' });
    expect(String(events[2].actor)).toBe(String(user._id));
    expect(events[2].institute).toBeTruthy();
    expect(events[3].action).toBe('auth.logout');
    expect(String(events[3].actor)).toBe(String(user._id));
  });
});
