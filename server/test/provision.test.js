import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { AuditEvent } from '../src/models/AuditEvent.js';
import { Institute } from '../src/models/Institute.js';
import { Membership } from '../src/models/Membership.js';
import { User } from '../src/models/User.js';
import { runProvisionCli } from '../src/scripts/provision.js';
import { parseProvisionArgs } from '../src/services/provision.js';

describe('Operator provisioning CLI', () => {
  let replSet;
  let app;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
    });
    await connectDb(replSet.getUri());
    app = createApp({
      clientOrigin: 'http://localhost:5173',
      sessionSecret: 'test-session-secret-with-32-plus-characters-alpha',
      csrfSecret: 'test-csrf-secret-with-32-plus-characters-beta',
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
    ]);
  });

  it('rejects password flags on the command line', () => {
    expect(() => parseProvisionArgs(['--password', 'secret'])).toThrow(/command-line/);
    expect(() => parseProvisionArgs(['-p', 'secret'])).toThrow(/command-line/);
    expect(() => parseProvisionArgs(['--password=secret'])).toThrow(/command-line/);
  });

  it('refuses to run in production unless --allow-production is passed', async () => {
    await expect(
      runProvisionCli({
        argv: ['--institute', 'Fictional Academy', '--email', 'owner@example.test'],
        nodeEnv: 'production',
        promptPassword: async () => 'fictional-passphrase-123',
        writeOut: () => {},
      })
    ).rejects.toThrow(/NODE_ENV=production/);
  });

  it('provisions a fictional institute and owner using injected fake password and allows login', async () => {
    const fakePassword = 'fictional-injected-passphrase';
    const outputs = [];

    const created = await runProvisionCli({
      argv: ['--institute', 'Kandy Demo Tuition', '--email', 'Owner@Example.test'],
      nodeEnv: 'development',
      promptPassword: async () => fakePassword,
      writeOut: (line) => outputs.push(line),
    });

    expect(created.instituteName).toBe('Kandy Demo Tuition');
    expect(created.email).toBe('owner@example.test');
    expect(created.role).toBe('owner');
    expect(outputs.join('\n')).not.toContain(fakePassword);

    const storedUser = await User.findById(created.userId).select('+passwordHash').lean();
    expect(storedUser.passwordHash.startsWith('$argon2id$')).toBe(true);

    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/auth/csrf');
    const loginRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrfRes.body.csrfToken)
      .send({ email: 'owner@example.test', password: fakePassword });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.role).toBe('owner');
    expect(loginRes.body.institute).toBe('Kandy Demo Tuition');
  });

  it('generates a random password once with --generate-password and allows --allow-production', async () => {
    const outputs = [];
    const created = await runProvisionCli({
      argv: [
        '--institute',
        'Galle Demo Tuition',
        '--email',
        'galle-owner@example.test',
        '--generate-password',
        '--allow-production',
      ],
      nodeEnv: 'production',
      writeOut: (line) => outputs.push(line),
    });

    expect(created.role).toBe('owner');
    const passwordLine = outputs.find((line) => line.startsWith('Generated password'));
    expect(passwordLine).toBeTruthy();
    const generatedPassword = passwordLine.split(': ').pop();
    expect(generatedPassword.length).toBeGreaterThanOrEqual(12);
  });

  it('rejects passwords shorter than 12 characters', async () => {
    await expect(
      runProvisionCli({
        argv: ['--institute', 'Short Pass Academy', '--email', 'short@example.test'],
        nodeEnv: 'development',
        promptPassword: async () => 'too-short',
        writeOut: () => {},
      })
    ).rejects.toThrow(/at least 12 characters/);
  });
});
