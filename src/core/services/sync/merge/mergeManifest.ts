/**
 * Three-way merge of JSON-shaped manifests by key path.
 *
 * - Objects merge recursively, so different keys changed on both sides both survive.
 * - Arrays and scalars are whole values.
 * - A key changed differently on both sides is a conflict; the local value is kept and the
 *   dotted key path is reported.
 * - Deletions follow the tree rules: deleted on one side and unchanged on the other deletes,
 *   deleted on one side and changed on the other is a conflict.
 *
 * Keys are read and written as ordinary data. `__proto__` and `constructor` are never treated
 * as prototypes, and the result is built with `Object.defineProperty` so a `__proto__` key
 * cannot pollute anything.
 */

type JsonObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(object: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function valueAt(value: unknown, key: string): unknown {
  if (!isPlainObject(value) || !hasOwn(value, key)) return undefined;
  return value[key];
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;

  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => deepEqual(item, b[index]));
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return (
      aKeys.length === bKeys.length &&
      aKeys.every((key) => hasOwn(b, key) && deepEqual(a[key], b[key]))
    );
  }

  return false;
}

function setValue(object: JsonObject, key: string, value: unknown): void {
  Object.defineProperty(object, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function mergeObjects(
  base: JsonObject,
  local: JsonObject,
  remote: JsonObject,
  path: string,
  conflicts: string[],
): JsonObject {
  const result: JsonObject = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);

  for (const key of keys) {
    const childPath = path === '' ? key : `${path}.${key}`;
    const value = mergeValue(
      valueAt(base, key),
      valueAt(local, key),
      valueAt(remote, key),
      childPath,
      conflicts,
    );

    // `undefined` means the key is absent from the merged manifest.
    if (value !== undefined) setValue(result, key, value);
  }

  return result;
}

function mergeValue(
  base: unknown,
  local: unknown,
  remote: unknown,
  path: string,
  conflicts: string[],
): unknown {
  const localChanged = !deepEqual(local, base);
  const remoteChanged = !deepEqual(remote, base);

  if (!localChanged && !remoteChanged) return base;
  if (localChanged && !remoteChanged) return local;
  if (!localChanged && remoteChanged) return remote;

  // Both sides changed.
  if (deepEqual(local, remote)) return local;

  if (isPlainObject(local) && isPlainObject(remote)) {
    return mergeObjects(isPlainObject(base) ? base : {}, local, remote, path, conflicts);
  }

  conflicts.push(path);
  return local;
}

export function mergeManifest(
  base: unknown,
  local: unknown,
  remote: unknown,
): { manifest: unknown; conflicts: string[] } {
  const conflicts: string[] = [];
  const manifest = mergeValue(base, local, remote, '', conflicts);
  return { manifest, conflicts };
}
