export function mergeUniqueById<T>(
  prev: T[],
  incoming: T[],
  getId: (item: T) => string,
): T[] {
  const seen = new Set(prev.map(getId));
  const merged = [...prev];
  for (const item of incoming) {
    const id = getId(item);
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(item);
    }
  }
  return merged;
}

export function prependUniqueById<T>(
  older: T[],
  prev: T[],
  getId: (item: T) => string,
): T[] {
  const seen = new Set(prev.map(getId));
  const uniqueOlder = older.filter((item) => !seen.has(getId(item)));
  return [...uniqueOlder, ...prev];
}

