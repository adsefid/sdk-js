import { dateFromWire, nullableDateFromWire } from "./dates.js";
import { AdsefidError, AdsefidTransportError } from "./errors.js";

export type JsonObject = Record<string, unknown>;

/**
 * Runs the mapping that turns a decoded response body into the public model. Anything other than
 * an SDK error (a missing field, a wrong type) means the body had an unexpected shape, which
 * surfaces as an `AdsefidTransportError` rather than a bare `TypeError`.
 */
export function mapResponse<T>(path: string, map: () => T): T {
  try {
    return map();
  } catch (err) {
    if (err instanceof AdsefidError) {
      throw err;
    }
    throw new AdsefidTransportError(`Unexpected response shape from ${path}`, err);
  }
}

function fail(field: string, expected: string): never {
  throw new Error(`'${field}' must be ${expected}.`);
}

export function obj(value: unknown, field: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(field, "an object");
  }
  return value as JsonObject;
}

export function arr(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) {
    fail(field, "an array");
  }
  return value;
}

export function list<T>(
  value: unknown,
  field: string,
  item: (element: unknown, elementField: string) => T,
): T[] {
  return arr(value, field).map((element, index) => item(element, `${field}[${index}]`));
}

export function str(value: unknown, field: string): string {
  if (typeof value !== "string") {
    fail(field, "a string");
  }
  return value;
}

export function num(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(field, "a number");
  }
  return value;
}

export function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    fail(field, "a boolean");
  }
  return value;
}

export function nullableStr(value: unknown, field: string): string | null {
  return value === null || value === undefined ? null : str(value, field);
}

export function date(value: unknown, field: string): Date {
  return dateFromWire(value, field);
}

export function nullableDate(value: unknown, field: string): Date | null {
  return nullableDateFromWire(value, field);
}
