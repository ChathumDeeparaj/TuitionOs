import { createApp } from './app.js';
import { connectDb, disconnectDb } from './config/db.js';
import { loadEnv } from './config/env.js';

async function start() {
  const env = loadEnv();
  await connectDb(env.MONGODB_URI);

  const app = createApp({
    clientOrigin: env.CLIENT_ORIGIN,
    sessionSecret: env.SESSION_SECRET,
    csrfSecret: env.CSRF_SECRET,
    nodeEnv: env.NODE_ENV,
    trustProxy: env.TRUST_PROXY,
    mongoUri: env.MONGODB_URI,
  });

  const server = app.listen(env.PORT, () => {
    console.log(`TuitionOS API listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('Failed to start TuitionOS API:', error.message);
  process.exit(1);
});
