import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AdsefidClient } from "../src/client.js";
import { AdsefidTransportError, AdsefidWebhookVerificationError } from "../src/errors.js";
import { verifyAndParseWebhook } from "../src/webhooks/verify.js";
import { fetchStub, TEST_API_KEY, TEST_BASE_URL } from "./helpers/fetchStub.js";
import { FIXTURES_DIR, fixtureBytes, fixtureJson, fixtureText } from "./helpers/fixtures.js";
import { type MutationRules, mutationsOf } from "./helpers/mutations.js";
import { nowTimestamp, sign } from "./helpers/webhookSign.js";

const NO_DISCRIMINATORS: ReadonlySet<string> = new Set();
const DYNAMIC_MAPS: ReadonlySet<string> = new Set(["counts", "parameters"]);

const RESPONSE_RULES: MutationRules = {
  nullable: {
    local_id: "string",
    message_id: "string",
    company_name: "string",
    email: "string",
    phone: "string",
    description: "string",
    send_time: "date",
    expiry_date: "date",
    delivery_time: "date",
  },
  dynamicMaps: DYNAMIC_MAPS,
  discriminators: NO_DISCRIMINATORS,
};

const NULLABLE_MESSAGE_ID = /bulk|p2p|cancel/;

function responseRulesFor(fixture: string): MutationRules {
  if (NULLABLE_MESSAGE_ID.test(fixture)) {
    return RESPONSE_RULES;
  }
  const { message_id: _required, ...nullable } = RESPONSE_RULES.nullable;
  return { ...RESPONSE_RULES, nullable };
}

const WEBHOOK_RULES: MutationRules = {
  nullable: { local_id: "string", delivery_time: "date" },
  dynamicMaps: NO_DISCRIMINATORS,
  discriminators: new Set(["type"]),
};

const IDS = { message_ids: ["m1"] };
const SEND_TIME = { receptor: "989120000000", line_number: "3000" };

type Call = (client: AdsefidClient) => Promise<unknown>;

const CALLS: Record<string, Call> = {
  "cancel.partial_success.json": (c) => c.sms.cancel(IDS),
  "sms.cancel.success.json": (c) => c.sms.cancel(IDS),
  "messenger.cancel.success.json": (c) => c.messenger.cancel(IDS),
  "sms.get_status.success.json": (c) => c.sms.getStatus(IDS),
  "sms.get_status.live.json": (c) => c.sms.getStatus(IDS),
  "messenger.get_status.success.json": (c) => c.messenger.getStatus(IDS),
  "sms.get_received.success.json": (c) => c.sms.getReceived({ line_number: "3000" }),
  "sms.send_single.success.json": (c) => c.sms.sendSingle({ ...SEND_TIME, message: "hi" }),
  "sms.send_bulk.partial_success.json": (c) =>
    c.sms.sendBulk({ receptors: [{ receptor: "1" }], message: "hi", line_number: "3000" }),
  "sms.send_p2p.partial_success.json": (c) =>
    c.sms.sendP2P({ messages: [{ receptor: "1", message: "hi" }], line_number: "3000" }),
  "sms.send_template.success.json": (c) =>
    c.sms.sendTemplate({ template_id: "t", parameters: { a: "b" }, ...SEND_TIME }),
  "sms.send_template.live.json": (c) =>
    c.sms.sendTemplate({ template_id: "t", parameters: { a: "b" }, ...SEND_TIME }),
  "messenger.send_single.success.json": (c) =>
    c.messenger.sendSingle({ message: "hi", receptor: "1", profile: "p" }),
  "messenger.send_bulk.success.json": (c) =>
    c.messenger.sendBulk({ receptors: [{ receptor: "1" }], message: "hi", profile: "p" }),
  "messenger.send_bulk.partial_success.json": (c) =>
    c.messenger.sendBulk({ receptors: [{ receptor: "1" }], message: "hi", profile: "p" }),
  "messenger.send_p2p.success.json": (c) =>
    c.messenger.sendP2P({ receptors: [{ receptor: "1", message: "hi" }], profile: "p" }),
  "messenger.send_p2p.partial_success.json": (c) =>
    c.messenger.sendP2P({ receptors: [{ receptor: "1", message: "hi" }], profile: "p" }),
  "messenger.send_template.success.json": (c) =>
    c.messenger.sendTemplate({
      template_id: "t",
      parameters: { a: "b" },
      receptor: "1",
      profile: "p",
    }),
  "messenger.upload_file.success.json": (c) =>
    c.messenger.uploadFile({
      file: new Uint8Array([1]),
      filename: "a.bin",
      contentType: "application/octet-stream",
    }),
  "user.get_info.success.json": (c) => c.user.getInfo(),
  "user.get_info.live.json": (c) => c.user.getInfo(),
  "user.get_lines.success.json": (c) => c.user.getLines(),
  "user.get_profiles.success.json": (c) => c.user.getProfiles(),
  "user.get_templates.success.json": (c) => c.user.getTemplates(),
  "user.get_templates.live.json": (c) => c.user.getTemplates(),
  "user.get_templates.unknown_type.json": (c) => c.user.getTemplates(),
};

function clientFor(body: string): AdsefidClient {
  return new AdsefidClient({
    apiKey: TEST_API_KEY,
    baseUrl: TEST_BASE_URL,
    fetchImpl: fetchStub({ body }).fetchImpl,
  });
}

const successFixtures = readdirSync(join(FIXTURES_DIR, "envelopes")).filter((name) =>
  fixtureText(`envelopes/${name}`).includes('"status": "success"'),
);

describe("success decoding of mutated golden fixtures", () => {
  it("covers every golden success envelope", () => {
    expect(Object.keys(CALLS).sort()).toEqual([...successFixtures].sort());
  });

  describe.each(successFixtures)("%s", (name) => {
    const call = CALLS[name] as Call;
    const document = fixtureJson(`envelopes/${name}`);

    it("decodes the original", async () => {
      await expect(call(clientFor(JSON.stringify(document)))).resolves.toBeDefined();
    });

    it("decodes or raises a transport error for every single-point mutation", async () => {
      const mutations = mutationsOf(document, responseRulesFor(name));
      expect(mutations.length).toBeGreaterThan(0);

      for (const { label, body, accepted } of mutations) {
        const outcome = await call(clientFor(JSON.stringify(body))).then(
          () => "decoded",
          (err: unknown) =>
            err instanceof AdsefidTransportError ? "transport error" : String(err),
        );
        expect(outcome, label).toBe(accepted ? "decoded" : "transport error");
      }
    });

    it("raises a transport error for a truncated body", async () => {
      const text = JSON.stringify(document);

      await expect(call(clientFor(text.slice(0, text.length >> 1)))).rejects.toBeInstanceOf(
        AdsefidTransportError,
      );
    });
  });
});

describe("webhook decoding of mutated golden bodies", () => {
  const secret = fixtureJson<{ secret: string }>("webhooks/signature_vector.json").secret;
  const bodies = ["receive.body.json", "status.body.json", "messenger_status.body.json"];

  it.each(bodies)("%s decodes or raises a verification error for every mutation", async (name) => {
    const original = JSON.parse(fixtureBytes(`webhooks/${name}`).toString("utf8")) as unknown;
    const mutations = mutationsOf(original, WEBHOOK_RULES);
    expect(mutations.length).toBeGreaterThan(0);

    for (const { label, body, accepted } of mutations) {
      const raw = Buffer.from(JSON.stringify(body), "utf8");
      const timestamp = nowTimestamp();
      const outcome = await verifyAndParseWebhook({
        rawBody: raw,
        signatureHeader: sign(secret, timestamp, raw),
        timestampHeader: timestamp,
        secret,
      }).then(
        () => "decoded",
        (err: unknown) =>
          err instanceof AdsefidWebhookVerificationError ? "verification error" : String(err),
      );
      expect(outcome, label).toBe(accepted ? "decoded" : "verification error");
    }
  });
});
