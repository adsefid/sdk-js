export type FieldKind = "string" | "number" | "boolean" | "array" | "object" | "date";

export interface MutationRules {
  /** Leaf keys the API may omit or null, with the kind each holds when present. */
  nullable: Record<string, FieldKind>;
  /** Keys whose value is a dynamic map: their entries are not individually required. */
  dynamicMaps: ReadonlySet<string>;
  /** Keys that select a variant: any change to them is rejected. */
  discriminators: ReadonlySet<string>;
}

export interface Mutation {
  label: string;
  body: unknown;
  accepted: boolean;
}

const DATE_KEYS: ReadonlySet<string> = new Set([
  "send_time",
  "expiry_date",
  "delivery_time",
  "receive_date",
  "created_at",
  "updated_at",
  "occurred_at",
]);

const REPLACEMENTS: ReadonlyArray<[string, unknown, FieldKind | "null"]> = [
  ["null", null, "null"],
  ["a string", "mutated", "string"],
  ["a number", 12345, "number"],
  ["a boolean", true, "boolean"],
  ["an empty array", [], "array"],
  ["an empty object", {}, "object"],
];

const JUNK_DATES = [
  "1",
  "2026-04-04",
  "2026-04-04T11:00:00",
  "2026-13-45T25:61:61Z",
  " 2026-04-04T11:00:00Z",
];

type Path = Array<string | number>;

function kindOf(value: unknown, key: string, rules: MutationRules): FieldKind | undefined {
  if (key in rules.nullable) {
    return rules.nullable[key];
  }
  if (DATE_KEYS.has(key)) {
    return "date";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (value === null) {
    return undefined;
  }
  return typeof value === "object" ? "object" : (typeof value as FieldKind);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function setAt(root: unknown, path: Path, value: unknown, remove = false): unknown {
  if (path.length === 0) {
    return value;
  }
  const copy = clone(root) as Record<string | number, unknown>;
  let cursor = copy;
  for (const segment of path.slice(0, -1)) {
    cursor = cursor[segment] as Record<string | number, unknown>;
  }
  const last = path[path.length - 1] as string | number;
  if (remove) {
    delete cursor[last];
  } else {
    cursor[last] = value;
  }
  return copy;
}

function acceptedReplacement(
  kind: FieldKind | undefined,
  replacement: FieldKind | "null",
  nullable: boolean,
  isElement: boolean,
  isDynamicMap: boolean,
): boolean {
  if (replacement === "null") {
    return nullable;
  }
  if (kind === undefined || kind === "date") {
    return false;
  }
  if (isElement || kind === "object") {
    return kind === "object" && replacement === "object" && isDynamicMap;
  }
  return kind === replacement;
}

function walk(
  value: unknown,
  path: Path,
  rules: MutationRules,
  out: Mutation[],
  root: unknown,
  insideMap: boolean,
): void {
  if (insideMap) {
    return;
  }
  const key = path.length === 0 ? "" : path[path.length - 1];
  const isElement = typeof key === "number";
  const leafKey = isElement ? String(path[path.length - 2] ?? "") : String(key);
  const nullable = leafKey in rules.nullable && !isElement;
  const locked = rules.discriminators.has(leafKey) || (path.length === 1 && leafKey === "status");
  const kind = kindOf(value, leafKey, rules);
  const isDynamicMap = rules.dynamicMaps.has(leafKey);
  const where = path.join(".") || "(root)";

  if (path.length > 0) {
    out.push({
      label: `${where} removed`,
      body: setAt(root, path, undefined, true),
      accepted: nullable && !locked,
    });
    for (const [name, replacement, replacementKind] of REPLACEMENTS) {
      const identical = JSON.stringify(replacement) === JSON.stringify(value);
      out.push({
        label: `${where} replaced with ${name}`,
        body: setAt(root, path, replacement),
        accepted:
          !locked &&
          (identical ||
            acceptedReplacement(kind, replacementKind, nullable, isElement, isDynamicMap)),
      });
    }
    if (kind === "date") {
      for (const junk of JUNK_DATES) {
        out.push({
          label: `${where} replaced with the junk date ${JSON.stringify(junk)}`,
          body: setAt(root, path, junk),
          accepted: false,
        });
      }
    }
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walk(item, [...path, index], rules, out, root, false);
    });
  } else if (typeof value === "object" && value !== null) {
    for (const [childKey, child] of Object.entries(value)) {
      walk(child, [...path, childKey], rules, out, root, isDynamicMap);
    }
  }
}

/**
 * Every single-point mutation of a JSON document: each key removed, each value swapped for a
 * wrong-typed one, and each datetime replaced by junk. `accepted` says whether a strict decoder
 * must still decode the result.
 */
export function mutationsOf(document: unknown, rules: MutationRules): Mutation[] {
  const out: Mutation[] = [];
  walk(document, [], rules, out, document, false);
  return out;
}
