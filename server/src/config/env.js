import dotenv from 'dotenv';
import { z } from 'zod';

const trustProxySchema = z
  .union([z.boolean(), z.number(), z.string()])
  .optional()
  .default('false')
  .transform((value, ctx) => {
    if (typeof value === 'boolean') {
      return value ? 1 : false;
    }
    if (typeof value === 'number') {
      if (!Number.isInteger(value) || value < 0 || value > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'TRUST_PROXY must be false, true, or an integer between 0 and 10',
        });
        return z.NEVER;
      }
      return value === 0 ? false : value;
    }
    const normalized = value.trim().toLowerCase();
    if (normalized === '' || normalized === 'false' || normalized === '0') {
      return false;
    }
    if (normalized === 'true') {
      return 1;
    }
    if (/^\d+$/.test(normalized)) {
      const hops = Number(normalized);
      if (hops >= 1 && hops <= 10) {
        return hops;
      }
    }
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'TRUST_PROXY must be false, true, or an integer between 0 and 10',
    });
    return z.NEVER;
  });

const secretSchema = (name) =>
  z
    .string({ required_error: `${name} is required` })
    .min(32, `${name} must be at least 32 characters`)
    .refine((value) => value.trim().length >= 32, `${name} must contain at least 32 non-whitespace characters`);

const envSchema = z
  .object({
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
    SESSION_SECRET: secretSchema('SESSION_SECRET'),
    CSRF_SECRET: secretSchema('CSRF_SECRET'),
    TRUST_PROXY: trustProxySchema,
  })
  .refine((data) => data.CSRF_SECRET !== data.SESSION_SECRET, {
    message: 'CSRF_SECRET must be different from SESSION_SECRET',
    path: ['CSRF_SECRET'],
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
