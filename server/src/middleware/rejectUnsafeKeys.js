/**
 * Recursively inspect an input object/array for MongoDB operator keys (`$...`)
 * or dotted keys (`a.b`). Only inspects values; never mutates or reassigns.
 * @param {unknown} value
 * @param {WeakSet<object>} seen
 * @returns {boolean}
 */
export function hasUnsafeKeys(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeKeys(item, seen));
  }

  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || /\[\s*\$/.test(key)) {
      return true;
    }
    if (hasUnsafeKeys(value[key], seen)) {
      return true;
    }
  }

  return false;
}

/**
 * Express middleware that inspects req.body, req.query, and req.params without
 * reassigning them (Express 5 compatibility) and rejects `$`-prefixed or `.`-containing keys.
 */
export function rejectUnsafeKeys(req, res, next) {
  if (hasUnsafeKeys(req.body) || hasUnsafeKeys(req.query) || hasUnsafeKeys(req.params)) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  return next();
}
