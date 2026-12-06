import { dateFromWire, nullableDateFromWire } from "../dates.js";
import { AdsefidError, AdsefidWebhookVerificationError } from "../errors.js";
import { list, nullableStr, num, obj, str } from "../wire.js";
import type { ReceiveWebhookItem, StatusWebhookItem, WebhookEvent } from "./events.js";
import { WEBHOOK_EVENT_TYPES } from "./headers.js";

export const DEFAULT_MAX_AGE_SECONDS = 300;
export const INVALID_SECRET_MESSAGE =
  "Webhook secret is not valid Base64; use the secret exactly as shown in your adsefid.com panel, or pass the decoded key as a Uint8Array";
export const EMPTY_SECRET_MESSAGE = "Webhook signing key is empty";
export const SIGNATURE_MISMATCH_MESSAGE = "Webhook signature mismatch";

const SIGNATURE_PREFIX = "v1=";
const KNOWN_EVENT_TYPES: ReadonlySet<WebhookEvent["type"]> = new Set(
  Object.values(WEBHOOK_EVENT_TYPES),
);

export function isCanonicalBase64(input: string, reencoded: string): boolean {
  return reencoded.replace(/=+$/, "") === input.replace(/=+$/, "");
}

export function parseTimestampHeader(timestampHeader: string): number {
  const timestamp = Number.parseInt(timestampHeader, 10);
  if (!Number.isFinite(timestamp) || String(timestamp) !== timestampHeader.trim()) {
    throw new AdsefidWebhookVerificationError(`Invalid timestamp header: "${timestampHeader}"`);
  }
  return timestamp;
}

export function parseSignatureHeader(signatureHeader: string): string {
  if (!signatureHeader.startsWith(SIGNATURE_PREFIX)) {
    throw new AdsefidWebhookVerificationError(
      `Signature header must start with "${SIGNATURE_PREFIX}"`,
    );
  }
  return signatureHeader.slice(SIGNATURE_PREFIX.length);
}

export function signingPrefix(timestamp: number): string {
  return `${timestamp}.`;
}

export function assertFresh(timestamp: number, maxAgeSeconds: number): void {
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > maxAgeSeconds) {
    throw new AdsefidWebhookVerificationError(
      `Webhook timestamp is stale: ${Math.abs(nowSeconds - timestamp)}s old, max allowed is ${maxAgeSeconds}s`,
    );
  }
}

export function parseWebhookBody(bodyText: string): WebhookEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch (err) {
    throw new AdsefidWebhookVerificationError(
      `Webhook body is not valid JSON: ${(err as Error).message}`,
    );
  }
  return parseWebhookEvent(parsed);
}

function parseWebhookEvent(value: unknown): WebhookEvent {
  if (typeof value !== "object" || value === null) {
    throw new AdsefidWebhookVerificationError("Webhook payload is not an object");
  }
  const type = (value as Record<string, unknown>).type;
  if (typeof type !== "string" || !KNOWN_EVENT_TYPES.has(type as WebhookEvent["type"])) {
    throw new AdsefidWebhookVerificationError(`Unknown webhook event type: ${String(type)}`);
  }
  try {
    return decodeWebhookEvent(value, type);
  } catch (err) {
    if (err instanceof AdsefidError) {
      throw err;
    }
    throw new AdsefidWebhookVerificationError(
      `Webhook payload is missing required fields or has invalid ones: ${(err as Error).message}`,
    );
  }
}

function decodeWebhookEvent(value: unknown, type: string): WebhookEvent {
  const o = obj(value, "payload");
  const base = {
    id: str(o.id, "id"),
    occurred_at: dateFromWire(o.occurred_at, "occurred_at", AdsefidWebhookVerificationError),
    attempt: num(o.attempt, "attempt"),
    version: str(o.version, "version"),
  };
  switch (type) {
    case WEBHOOK_EVENT_TYPES.receive:
      return { ...base, type, data: list(o.data, "data", receiveItem) };
    case WEBHOOK_EVENT_TYPES.status:
      return { ...base, type, data: list(o.data, "data", statusItem) };
    case WEBHOOK_EVENT_TYPES.messengerStatus:
      return { ...base, type, data: list(o.data, "data", statusItem) };
    default:
      throw new AdsefidWebhookVerificationError(`Unknown webhook event type: ${String(type)}`);
  }
}

function receiveItem(value: unknown, field: string): ReceiveWebhookItem {
  const o = obj(value, field);
  return {
    id: num(o.id, `${field}.id`),
    line_number: str(o.line_number, `${field}.line_number`),
    sender: str(o.sender, `${field}.sender`),
    message: str(o.message, `${field}.message`),
    receive_date: dateFromWire(
      o.receive_date,
      `${field}.receive_date`,
      AdsefidWebhookVerificationError,
    ),
  };
}

function statusItem(value: unknown, field: string): StatusWebhookItem {
  const o = obj(value, field);
  return {
    id: str(o.id, `${field}.id`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    status_delivery: num(o.status_delivery, `${field}.status_delivery`),
    delivery_time: nullableDateFromWire(
      o.delivery_time,
      `${field}.delivery_time`,
      AdsefidWebhookVerificationError,
    ),
  };
}
