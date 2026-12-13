import mongoose from 'mongoose';

/**
 * Connect Mongoose to MongoDB.
 * @param {string} uri
 */
export async function connectDb(uri) {
  await mongoose.connect(uri);
  return mongoose.connection;
}

/**
 * Disconnect Mongoose from MongoDB.
 */
export async function disconnectDb() {
  await mongoose.disconnect();
}

/**
 * Return a safe database connection status string without hostnames or errors.
 * @returns {'connected' | 'disconnected'}
 */
export function getDbStatus() {
  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
}
