import dotenv from 'dotenv';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z
    .string({ required_error: 'MONGODB_URI is required' })
    .trim()
    .min(1, 'MONGODB_URI is required')
    .refine(
      (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
      'MONGODB_URI must start with mongodb:// or mongodb+srv://'
    ),
  CLIENT_ORIGIN: z
    .string()
    .trim()
    .url('CLIENT_ORIGIN must be a valid URL')
    .default('http://localhost:5173'),
});

/**
 * Validate raw environment variables without logging secret values.
 * @param {Record<string, string | undefined>} rawEnv
 */
export function parseEnv(rawEnv = process.env) {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

/**
 * Load server/.env in non-test environments and validate environment variables.
 */
export function loadEnv() {
  if (process.env.NODE_ENV !== 'test') {
    dotenv.config({ quiet: true });
  }
  return parseEnv(process.env);
}
