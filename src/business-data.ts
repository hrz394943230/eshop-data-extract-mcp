export const internalFields = new Set(['tab_id', 'tab_ids']);

/** Business contracts never publish browser target handles, including nested result metadata. */
export function withoutBrowserHandles(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBrowserHandles);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !internalFields.has(key)).map(([key, child]) => [key, withoutBrowserHandles(child)]));
  return value;
}
