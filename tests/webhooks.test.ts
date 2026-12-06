import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AdsefidValidationError, AdsefidWebhookVerificationError } from "../src/errors.js";
import type { WebhookEvent } from "../src/webhooks/events.js";
import {
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_HEADERS,
  WEBHOOK_HEADERS_LOWERCASE,
} from "../src/webhooks/headers.js";
import { verifyAndParseWebhook } from "../src/webhooks/verify.js";
import { fixtureBytes, fixtureJson } from "./helpers/fixtures.js";
import { nowTimestamp, sign } from "./helpers/webhookSign.js";

interface SignatureVector {
  secret: string;
  timestamp: string;
  body_file: string;
  signature: string;
  tampered_signature: string;
}

const VECTOR = fixtureJson<SignatureVector>("webhooks/signature_vector.json");
const GOLDEN_BODY = fixtureBytes(VECTOR.body_file);
const A_CENTURY = 100 * 365 * 24 * 60 * 60;

describe("verifyAndParseWebhook", () => {
  describe("the golden vector", () => {
    /**
     * The cross-SDK vector. It proves the HMAC key is the Base64-DECODED secret
     * bytes rather than the UTF-8 bytes of the Base64 string the panel shows.
     * Its timestamp is fixed, so the staleness window has to be opened wide.
     */
    it("verifies and parses", async () => {
      const event = await verifyAndParseWebhook({
        rawBody: GOLDEN_BODY,
        signatureHeader: VECTOR.signature,
        timestampHeader: VECTOR.timestamp,
        secret: VECTOR.secret,
        maxAgeSeconds: A_CENTURY,
      });

      expect(event.type).toBe("receive");
      expect(event.attempt).toBe(1);
      expect(event.version).toBe("1");
      expect(event.id).toBeTruthy();
      if (event.type !== "receive") {
        throw new Error("expected a receive event");
      }
      expect(event.data).toHaveLength(1);
      expect(event.data[0]?.sender).toBeTruthy();
    });

    it("rejects a signature keyed with the UTF-8 bytes of the Base64 secret", async () => {
      // Regression guard: this is what the SDK used to compute, and it never
      // matched a real delivery.
      const wrong = `v1=${createHmac("sha256", VECTOR.secret)
        .update(Buffer.from(`${VECTOR.timestamp}.`, "utf8"))
        .update(GOLDEN_BODY)
        .digest("base64")}`;

      expect(wrong).not.toBe(VECTOR.signature);
      await expect(
        verifyAndParseWebhook({
          rawBody: GOLDEN_BODY,
          signatureHeader: wrong,
          timestampHeader: VECTOR.timestamp,
          secret: VECTOR.secret,
          maxAgeSeconds: A_CENTURY,
        }),
      ).rejects.toThrow(AdsefidWebhookVerificationError);
    });

    it("accepts the decoded key as a Uint8Array", async () => {
      const key = new Uint8Array(Buffer.from(VECTOR.secret, "base64"));

      const event = await verifyAndParseWebhook({
        rawBody: GOLDEN_BODY,
        signatureHeader: VECTOR.signature,
        timestampHeader: VECTOR.timestamp,
        secret: key,
        maxAgeSeconds: A_CENTURY,
      });

      expect(event.type).toBe("receive");
    });

    it("accepts a string body as well as a Buffer", async () => {
      const event = await verifyAndParseWebhook({
        rawBody: GOLDEN_BODY.toString("utf8"),
        signatureHeader: VECTOR.signature,
        timestampHeader: VECTOR.timestamp,
        secret: VECTOR.secret,
        maxAgeSeconds: A_CENTURY,
      });

      expect(event.type).toBe("receive");
    });
  });

  describe("each event type parses to its own shape", () => {
    const cases = [
      ["receive", "webhooks/receive.body.json"],
      ["status", "webhooks/status.body.json"],
      ["messenger.status", "webhooks/messenger_status.body.json"],
    ] as const;

    it.each(cases)("parses %s", async (expectedType, fixture) => {
      const body = fixtureBytes(fixture);
      const timestamp = nowTimestamp();

      const event = await verifyAndParseWebhook({
        rawBody: body,
        signatureHeader: sign(VECTOR.secret, timestamp, body),
        timestampHeader: timestamp,
        secret: VECTOR.secret,
      });

      expect(event.type).toBe(expectedType);
      expect(event.data.length).toBeGreaterThan(0);
      expect(event.occurred_at).toBeInstanceOf(Date);
      if (event.type === "receive") {
        expect(event.data[0]?.receive_date).toBeInstanceOf(Date);
      } else {
        expect(event.data[0]?.delivery_time).toBeInstanceOf(Date);
      }
    });

    it("types a status delivery code", async () => {
      const body = fixtureBytes("webhooks/status.body.json");
      const timestamp = nowTimestamp();

      const event = await verifyAndParseWebhook({
        rawBody: body,
        signatureHeader: sign(VECTOR.secret, timestamp, body),
        timestampHeader: timestamp,
        secret: VECTOR.secret,
      });

      if (event.type !== "status") {
        throw new Error("expected a status event");
      }
      expect(event.data[0]?.status_delivery).toBe(1002);
      expect(event.data[0]?.local_id).toBe("order-10001");
    });
  });

  describe("rejections", () => {
    function freshlySigned() {
      const timestamp = nowTimestamp();
      return { timestamp, signature: sign(VECTOR.secret, timestamp, GOLDEN_BODY) };
    }

    // Assert the error type only, never the message: a doubly-invalid request may
    // report either failure depending on the order the checks run in.
    const cases: Array<[string, () => Promise<WebhookEvent>]> = [
      [
        "an empty Uint8Array key",
        () => {
          const timestamp = nowTimestamp();
          const emptyKeySignature = `v1=${createHmac("sha256", Buffer.alloc(0))
            .update(`${timestamp}.`)
            .update(GOLDEN_BODY)
            .digest("base64")}`;
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: emptyKeySignature,
            timestampHeader: timestamp,
            secret: new Uint8Array(0),
          });
        },
      ],
      [
        "an empty string secret",
        () => {
          const { timestamp, signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: signature,
            timestampHeader: timestamp,
            secret: "",
          });
        },
      ],
      [
        "a non-ASCII signature",
        () => {
          const { timestamp } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: "v1=é",
            timestampHeader: timestamp,
            secret: VECTOR.secret,
          });
        },
      ],
      [
        "a tampered signature",
        () =>
          verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: VECTOR.tampered_signature,
            timestampHeader: VECTOR.timestamp,
            secret: VECTOR.secret,
            maxAgeSeconds: A_CENTURY,
          }),
      ],
      [
        "a tampered body",
        () => {
          const { timestamp, signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: Buffer.concat([GOLDEN_BODY, Buffer.from(" ")]),
            signatureHeader: signature,
            timestampHeader: timestamp,
            secret: VECTOR.secret,
          });
        },
      ],
      [
        "a missing v1= prefix",
        () => {
          const { timestamp, signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: signature.slice("v1=".length),
            timestampHeader: timestamp,
            secret: VECTOR.secret,
          });
        },
      ],
      [
        "a wrong secret",
        () => {
          const { timestamp, signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: signature,
            timestampHeader: timestamp,
            secret: Buffer.from("a-completely-different-32-byte!!!").toString("base64"),
          });
        },
      ],
      [
        "a secret that is not Base64",
        () => {
          const { timestamp, signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: signature,
            timestampHeader: timestamp,
            secret: "not base64 !!",
          });
        },
      ],
      [
        "a non-numeric timestamp",
        () => {
          const { signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: signature,
            timestampHeader: "not-a-number",
            secret: VECTOR.secret,
          });
        },
      ],
      [
        "an empty timestamp",
        () => {
          const { signature } = freshlySigned();
          return verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: signature,
            timestampHeader: "",
            secret: VECTOR.secret,
          });
        },
      ],
    ];

    it.each(cases)("rejects %s", async (_name, call) => {
      await expect(call()).rejects.toThrow(AdsefidWebhookVerificationError);
    });

    it("rejects an invalid payload datetime", async () => {
      const payload = fixtureJson<Record<string, unknown>>("webhooks/receive.body.json");
      payload.occurred_at = "not-a-date";
      const body = Buffer.from(JSON.stringify(payload));
      const timestamp = nowTimestamp();

      await expect(
        verifyAndParseWebhook({
          rawBody: body,
          signatureHeader: sign(VECTOR.secret, timestamp, body),
          timestampHeader: timestamp,
          secret: VECTOR.secret,
        }),
      ).rejects.toThrow(AdsefidWebhookVerificationError);
    });

    it.each([
      ["stale", -600],
      ["in the future", 600],
    ])("rejects a timestamp %s", async (_name, offset) => {
      const timestamp = nowTimestamp(offset);

      await expect(
        verifyAndParseWebhook({
          rawBody: GOLDEN_BODY,
          signatureHeader: sign(VECTOR.secret, timestamp, GOLDEN_BODY),
          timestampHeader: timestamp,
          secret: VECTOR.secret,
        }),
      ).rejects.toThrow(/stale/);
    });

    it("accepts a signature whose Base64 padding was stripped", async () => {
      const timestamp = nowTimestamp();
      const signature = sign(VECTOR.secret, timestamp, GOLDEN_BODY).replace(/=+$/, "");

      const event = await verifyAndParseWebhook({
        rawBody: GOLDEN_BODY,
        signatureHeader: signature,
        timestampHeader: timestamp,
        secret: VECTOR.secret,
      });

      expect(event.type).toBe("receive");
    });

    it.each(["v1=!!!not-base64!!!", "v1=AAAA", "v1="])(
      "rejects the garbage signature %j",
      async (signatureHeader) => {
        await expect(
          verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader,
            timestampHeader: nowTimestamp(),
            secret: VECTOR.secret,
          }),
        ).rejects.toThrow(/signature mismatch/);
      },
    );

    it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])(
      "rejects maxAgeSeconds %j",
      async (maxAgeSeconds) => {
        const timestamp = nowTimestamp();

        await expect(
          verifyAndParseWebhook({
            rawBody: GOLDEN_BODY,
            signatureHeader: sign(VECTOR.secret, timestamp, GOLDEN_BODY),
            timestampHeader: timestamp,
            secret: VECTOR.secret,
            maxAgeSeconds,
          }),
        ).rejects.toThrow(AdsefidValidationError);
      },
    );

    it("honours a widened maxAgeSeconds", async () => {
      const timestamp = nowTimestamp(-600);
      const signature = sign(VECTOR.secret, timestamp, GOLDEN_BODY);
      const params = {
        rawBody: GOLDEN_BODY,
        signatureHeader: signature,
        timestampHeader: timestamp,
        secret: VECTOR.secret,
      };

      await expect(verifyAndParseWebhook(params)).rejects.toThrow(AdsefidWebhookVerificationError);
      expect((await verifyAndParseWebhook({ ...params, maxAgeSeconds: 900 })).type).toBe("receive");
    });

    it("checks the signature before freshness", async () => {
      // All five SDKs report the signature first for a doubly-invalid request.
      await expect(
        verifyAndParseWebhook({
          rawBody: GOLDEN_BODY,
          signatureHeader: VECTOR.tampered_signature,
          timestampHeader: nowTimestamp(-600),
          secret: VECTOR.secret,
        }),
      ).rejects.toThrow(/signature/);
    });

    it.each([
      ["an unknown event type", fixtureBytes("webhooks/unknown_type.body.json")],
      ["a body that is not JSON", Buffer.from("<html>nope</html>")],
      ["JSON that is not an object", Buffer.from("[1,2,3]")],
      ["a payload missing required fields", Buffer.from('{"type":"receive"}')],
    ])("rejects %s", async (_name, body) => {
      const timestamp = nowTimestamp();

      await expect(
        verifyAndParseWebhook({
          rawBody: body,
          signatureHeader: sign(VECTOR.secret, timestamp, body),
          timestampHeader: timestamp,
          secret: VECTOR.secret,
        }),
      ).rejects.toThrow(AdsefidWebhookVerificationError);
    });
  });
});

describe("header and event constants", () => {
  it("carries the literal wire header names", () => {
    // Renaming any of these breaks every deployed receiver.
    expect(WEBHOOK_HEADERS.id).toBe("X-Atlas-Webhook-Id");
    expect(WEBHOOK_HEADERS.signature).toBe("X-Atlas-Webhook-Signature");
    expect(WEBHOOK_HEADERS.timestamp).toBe("X-Atlas-Webhook-Timestamp");
    expect(WEBHOOK_HEADERS.event).toBe("X-Atlas-Webhook-Event");
    expect(WEBHOOK_HEADERS.attempt).toBe("X-Atlas-Webhook-Attempt");
  });

  it("offers lowercase names for node:http, which lowercases incoming headers", () => {
    for (const key of Object.keys(WEBHOOK_HEADERS) as Array<keyof typeof WEBHOOK_HEADERS>) {
      expect(WEBHOOK_HEADERS_LOWERCASE[key]).toBe(WEBHOOK_HEADERS[key].toLowerCase());
    }
  });

  it("carries the documented event type values", () => {
    expect(WEBHOOK_EVENT_TYPES.receive).toBe("receive");
    expect(WEBHOOK_EVENT_TYPES.status).toBe("status");
    expect(WEBHOOK_EVENT_TYPES.messengerStatus).toBe("messenger.status");
  });
});
