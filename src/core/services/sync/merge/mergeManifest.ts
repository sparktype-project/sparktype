/**
 * Three-way merge of JSON-shaped manifests by key path.
 *
 * - Objects merge recursively, so different keys changed on both sides both survive.
 * - Arrays of objects that all carry a stable string key merge as keyed collections (see
 *   `KEYED_ARRAY_KEYS`); any other array and every scalar is a whole value.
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

/**
 * The stable key of each keyed array, by the array's own property name.
 *
 * `structure` and `children` are `StructureNode[]` and are keyed by their content `path`;
 * `collectionItems` (`CollectionItemRef[]`) likewise. `collections`, `tags`, `tagGroups`,
 * `layouts` and `themes` are keyed by their `id` (see `src/core/types/index.ts`). `children`
 * nested in a structure node is the same node type as `structure` itself.
 */
const KEYED_ARRAY_KEYS: Record<string, string> = {
  structure: 'path',
  children: 'path',
  collectionItems: 'path',
  collections: 'id',
  tags: 'id',
  tagGroups: 'id',
  layouts: 'id',
  themes: 'id',
};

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

/** The property name an array is stored under, or `''` for the manifest root. */
function lastSegment(path: string): string {
  const index = path.lastIndexOf('.');
  return index === -1 ? path : path.slice(index + 1);
}

/**
 * The stable key of the array at `path`, when every element on each side carries it as a
 * non-empty string. Returns `null` when the array is not keyed, which keeps it a whole value.
 */
function keyedArrayKey(
  path: string,
  base: unknown,
  local: unknown[],
  remote: unknown[],
): string | null {
  const key = KEYED_ARRAY_KEYS[lastSegment(path)];
  if (!key) return null;

  const carriesKey = (item: unknown): boolean =>
    isPlainObject(item) && typeof item[key] === 'string' && (item[key] as string).length > 0;

  if (!local.every(carriesKey) || !remote.every(carriesKey)) return null;
  if (Array.isArray(base) && !base.every(carriesKey)) return null;

  return key;
}

function indexByKey(items: unknown[], key: string): Map<string, JsonObject> {
  const index = new Map<string, JsonObject>();
  for (const item of items) {
    const object = item as JsonObject;
    index.set(object[key] as string, object);
  }
  return index;
}

function orderOf(items: unknown[], key: string, wanted: Set<string>): string[] {
  const order: string[] = [];
  for (const item of items) {
    const value = (item as JsonObject)[key] as string;
    if (wanted.has(value) && !order.includes(value)) order.push(value);
  }
  return order;
}

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * Merges an array of keyed objects: per-key three-way merge, order by base then additions.
 *
 * A key removed on one side and changed on the other conflicts at `path.key`; a field changed
 * differently on both sides conflicts at `path.key.field`. When both sides reordered the
 * elements that survive on all three sides into different relative orders, the array's own
 * `path` is reported. `local` is kept for conflicts, as everywhere else.
 */
function mergeKeyedArray(
  base: unknown,
  local: unknown[],
  remote: unknown[],
  path: string,
  key: string,
  conflicts: string[],
): unknown[] {
  const baseArray = Array.isArray(base) ? base : [];
  const baseIndex = indexByKey(baseArray, key);
  const localIndex = indexByKey(local, key);
  const remoteIndex = indexByKey(remote, key);

  const merged = new Map<string, JsonObject>();

  for (const elementKey of new Set([...baseIndex.keys(), ...localIndex.keys(), ...remoteIndex.keys()])) {
    const value = mergeValue(
      baseIndex.get(elementKey),
      localIndex.get(elementKey),
      remoteIndex.get(elementKey),
      `${path}.${elementKey}`,
      conflicts,
    );

    if (isPlainObject(value)) merged.set(elementKey, value);
  }

  const survivors = new Set(
    [...merged.keys()].filter(
      (elementKey) =>
        baseIndex.has(elementKey) && localIndex.has(elementKey) && remoteIndex.has(elementKey),
    ),
  );
  const baseOrder = orderOf(baseArray, key, survivors);
  const localOrder = orderOf(local, key, survivors);
  const remoteOrder = orderOf(remote, key, survivors);

  const localMoved = !sameOrder(baseOrder, localOrder);
  const remoteMoved = !sameOrder(baseOrder, remoteOrder);

  if (localMoved && remoteMoved && !sameOrder(localOrder, remoteOrder)) {
    conflicts.push(path);
  }

  // A reorder made on one side wins over an unchanged order on the other (the other side may
  // only have added or edited elements); local wins when both moved and conflict was reported.
  const survivorOrder = localMoved ? localOrder : remoteMoved ? remoteOrder : baseOrder;
  const queue = [...survivorOrder];

  const result: unknown[] = [];
  const added = new Set<string>();

  // Walk the base positions: a position held by a surviving element takes the next element of the
  // winning order, any other kept element stays where the base had it.
  for (const elementKey of baseIndex.keys()) {
    if (!merged.has(elementKey)) continue;
    const placed = survivors.has(elementKey) ? (queue.shift() as string) : elementKey;
    result.push(merged.get(placed));
    added.add(placed);
  }

  // Additions keep their own side's order: local first, then remote.
  for (const elements of [local, remote]) {
    for (const item of elements) {
      const elementKey = (item as JsonObject)[key] as string;
      if (added.has(elementKey) || !merged.has(elementKey)) continue;
      result.push(merged.get(elementKey));
      added.add(elementKey);
    }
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

  if (Array.isArray(local) && Array.isArray(remote)) {
    const key = keyedArrayKey(path, base, local, remote);
    if (key) return mergeKeyedArray(base, local, remote, path, key, conflicts);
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
