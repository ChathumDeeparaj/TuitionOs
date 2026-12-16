import { AuditEvent } from '../models/AuditEvent.js';

const FORBIDDEN_METADATA_KEYS = new Set([
  'password',
  'passwordHash',
  'secret',
  'token',
  'csrfToken',
  'email',
]);

/**
 * Copy only safe scalar/array metadata fields and drop any sensitive keys.
 * @param {Record<string, unknown>} metadata
 */
function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }
  const safe = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (FORBIDDEN_METADATA_KEYS.has(key)) {
      continue;
    }
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      safe[key] = value;
    }
  }
  return safe;
}

/**
 * Persist an AuditEvent record with safe metadata only.
 * @param {{ institute?: unknown, actor?: unknown, action: string, metadata?: Record<string, unknown> }} event
 */
export async function writeAuditEvent({ institute, actor, action, metadata = {} }) {
  return AuditEvent.create({
    ...(institute ? { institute } : {}),
    ...(actor ? { actor } : {}),
    action,
    metadata: sanitizeMetadata(metadata),
  });
}
