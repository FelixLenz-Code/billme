const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Deep equality for JSON-like data; a missing key equals undefined.
export const isEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => isEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => isEqual(a[key], b[key]));
  }
  return false;
};

// Three-way merge: applies only what changed between `base` and `edited` to
// `current`. Arrays count as one value.
export const mergeEdits = <T>(base: T, edited: T, current: T): T => {
  if (isEqual(base, edited)) return current;
  if (!isPlainObject(base) || !isPlainObject(edited) || !isPlainObject(current)) return edited;
  const result: Record<string, unknown> = { ...current };
  for (const key of new Set([...Object.keys(base), ...Object.keys(edited)])) {
    result[key] = mergeEdits(base[key], edited[key], current[key]);
  }
  return result as T;
};
