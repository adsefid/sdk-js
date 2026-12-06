import { beforeEach, describe, expect, it } from "vitest";
import { AdsefidClient } from "../src/client.js";
import { isWebServiceMessageStatus, isWebServiceResponseCode } from "../src/enums.js";
import { AdsefidTransportError, AdsefidValidationError } from "../src/errors.js";
import type { TemplateParameters } from "../src/index.js";
import { SmsResource } from "../src/resources/sms.js";
import {
  bodyJson,
  fetchStub,
  queryOf,
  TEST_API_KEY,
  TEST_BASE_URL,
  testConfig,
} from "./helpers/fetchStub.js";
import { fixtureJson, fixtureText } from "./helpers/fixtures.js";

function resourceFor(fixture: string) {
  const stub = fetchStub({ body: fixtureText(fixture) });
  return { sms: new SmsResource(testConfig(stub)), stub };
}

describe("request building", () => {
  it("sends a single SMS with only the fields that were supplied", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.send_single.success.json");

    await sms.sendSingle({
      receptor: "98912xxxxxxx",
      line_number: "3000xxxx",
      message: "hello",
    });

    const call = stub.only();
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${TEST_BASE_URL}/v1/sms/single`);
    expect(call.headers["X-API-KEY"]).toBe(TEST_API_KEY);
    expect(call.headers["User-Agent"]).toMatch(/^adsefid-js\//);
    expect(bodyJson(call)).toEqual({
      receptor: "98912xxxxxxx",
      line_number: "3000xxxx",
      message: "hello",
    });
    // An omitted optional must be absent, not null.
    for (const key of ["send_time", "local_id", "hide", "line_selector"]) {
      expect(bodyJson(call)).not.toHaveProperty(key);
    }
  });

  it("passes every supplied optional through", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.send_single.success.json");

    await sms.sendSingle({
      receptor: "98912xxxxxxx",
      line_number: "3000xxxx",
      message: "hello",
      local_id: "order-1",
      hide: true,
      line_selector: 2,
      send_time: new Date("2026-04-04T11:00:00+03:30"),
    });

    expect(bodyJson(stub.only())).toMatchObject({
      local_id: "order-1",
      hide: true,
      line_selector: 2,
      send_time: "2026-04-04T07:30:00.000Z",
    });
  });

  const scheduledRequests: Array<
    [string, string, (sms: SmsResource, date: Date) => Promise<unknown>, string]
  > = [
    [
      "bulk send_time",
      "envelopes/sms.send_bulk.partial_success.json",
      (sms, date) =>
        sms.sendBulk({
          receptors: [{ receptor: "a" }],
          message: "m",
          line_number: "3000",
          send_time: date,
        }),
      "send_time",
    ],
    [
      "p2p send_time",
      "envelopes/sms.send_p2p.partial_success.json",
      (sms, date) =>
        sms.sendP2P({
          messages: [{ receptor: "a", message: "m" }],
          line_number: "3000",
          send_time: date,
        }),
      "send_time",
    ],
    [
      "template expiry_date",
      "envelopes/sms.send_template.success.json",
      (sms, date) =>
        sms.sendTemplate({
          template_id: "t",
          parameters: {},
          receptor: "a",
          line_number: "3000",
          expiry_date: date,
        }),
      "expiry_date",
    ],
  ];

  it.each(scheduledRequests)("serializes %s explicitly", async (_name, fixture, call, field) => {
    const { sms, stub } = resourceFor(fixture);
    const date = new Date("2026-04-04T11:00:00+03:30");

    await call(sms, date);

    expect(bodyJson(stub.only())[field]).toBe(date.toISOString());
  });

  it("sends status IDs in a QUERY JSON body", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.get_status.success.json");

    const result = await sms.getStatus({ message_ids: ["m1", "m2"], local_ids: ["l1"] });

    const call = stub.only();
    expect(call.method).toBe("QUERY");
    expect(new URL(call.url).search).toBe("");
    expect(call.headers["Content-Type"]).toBe("application/json");
    expect(bodyJson(call)).toEqual({ message_ids: ["m1", "m2"], local_ids: ["l1"] });
    expect(result.receptors[0]?.send_time).toBeInstanceOf(Date);
    expect(result.receptors[0]?.delivery_time).toBeNull();
  });

  it("omits an ID field when its array is empty", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.get_status.success.json");

    await sms.getStatus({ message_ids: ["m1"], local_ids: [] });

    expect(bodyJson(stub.only())).toEqual({ message_ids: ["m1"] });
  });

  it("builds the receive query", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.get_received.success.json");

    const since = new Date("2026-04-04T00:00:00+03:30");
    await sms.getReceived({ line_number: "3000xxxx", count: 10, since });

    const query = queryOf(stub.only());
    expect(query.get("line_number")).toBe("3000xxxx");
    expect(query.get("count")).toBe("10");
    expect(query.get("since")).toBe(since.toISOString());
  });

  it("omits an unspecified since value", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.get_received.success.json");

    await sms.getReceived({ line_number: "3000xxxx" });

    expect(queryOf(stub.only()).has("since")).toBe(false);
  });
});

describe("template parameters", () => {
  /**
   * A number-typed parameter sent as a string keeps its exact digits: the
   * service substitutes such a value verbatim. JavaScript numbers are IEEE-754
   * doubles, so a string is the only way to express 001234 or an exact 1.50.
   */
  it("keeps leading zeros and exact decimals when sent as strings", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.send_template.success.json");

    await sms.sendTemplate({
      template_id: "otp_login",
      parameters: {
        code: "459122",
        invoice: "001234",
        exact_amount: "1.50",
        quantity: 2,
        rate: 19.99,
      },
      receptor: "98912xxxxxxx",
      line_number: "3000xxxx",
    });

    expect(bodyJson(stub.only()).parameters).toEqual({
      code: "459122",
      invoice: "001234",
      exact_amount: "1.50",
      quantity: 2,
      rate: 19.99,
    });
  });

  /**
   * The shared cross-SDK example. All five SDKs serialize this parameter map to
   * the same JSON, which is what keeps a template rendered identically no
   * matter which SDK sent it.
   */
  it("serializes the shared example as the other SDKs do", () => {
    const example = fixtureJson<{
      parameters: TemplateParameters;
      expected_json: string;
    }>("validation/template_parameters.json");

    const sorted = Object.fromEntries(
      Object.entries(example.parameters).sort(([a], [b]) => (a < b ? -1 : 1)),
    );

    expect(JSON.stringify(sorted)).toBe(example.expected_json);
  });

  it("shows why a number literal would not do", () => {
    // Documented here so the reason the SDK accepts strings stays visible.
    expect(JSON.stringify(1234)).toBe("1234");
    expect(JSON.stringify(1.5)).toBe("1.5");
    expect(JSON.stringify("001234")).toBe('"001234"');
    expect(JSON.stringify("1.50")).toBe('"1.50"');
  });

  it("echoes the response parameters back", async () => {
    const { sms } = resourceFor("envelopes/sms.send_template.success.json");

    const result = await sms.sendTemplate({
      template_id: "otp_login",
      parameters: { code: "459122" },
      receptor: "98912xxxxxxx",
      line_number: "3000xxxx",
    });

    expect(result.parameters).toEqual({ code: "459122", minutes: 2 });
    expect(result.send_time).toBeInstanceOf(Date);
    expect(result.expiry_date).toBeInstanceOf(Date);
  });

  it("does not parse datetime-like template parameter keys", async () => {
    const fixture = fixtureJson<{
      status: string;
      data: { parameters: Record<string, string | number> };
    }>("envelopes/sms.send_template.success.json");
    fixture.data.parameters.send_time = "literal parameter value";
    const stub = fetchStub({ body: JSON.stringify(fixture) });
    const sms = new SmsResource(testConfig(stub));

    const result = await sms.sendTemplate({
      template_id: "otp_login",
      parameters: {},
      receptor: "a",
      line_number: "3000",
    });

    expect(result.parameters.send_time).toBe("literal parameter value");
  });
});

describe("response parsing", () => {
  it("parses a single send", async () => {
    const { sms } = resourceFor("envelopes/sms.send_single.success.json");

    const result = await sms.sendSingle({
      receptor: "98912xxxxxxx",
      line_number: "3000xxxx",
      message: "hi",
    });

    expect(result.status).toBe(1000);
    expect(result.segment_count).toBe(1);
    expect(result.cost).toBe(120);
    expect(result.send_time).toBeInstanceOf(Date);
    expect(result.send_time?.toISOString()).toBe("2026-04-04T07:00:00.000Z");
  });

  it("parses a cancel result", async () => {
    const { sms } = resourceFor("envelopes/sms.cancel.success.json");

    const result = await sms.cancel({ message_ids: ["m1"] });

    expect(Array.isArray(result.cancelled_messages)).toBe(true);
    expect(Array.isArray(result.failed_to_cancel)).toBe(true);
  });

  it("parses received messages", async () => {
    const { sms } = resourceFor("envelopes/sms.get_received.success.json");

    const result = await sms.getReceived({ line_number: "3000xxxx" });

    expect(result.messages.length).toBeGreaterThan(0);
    expect(result.messages[0]?.receive_date).toBeInstanceOf(Date);
  });

  it("keeps a null send_time as null rather than failing the call", async () => {
    const fixture = fixtureJson<{ data: Record<string, unknown> }>(
      "envelopes/sms.send_single.success.json",
    );
    fixture.data.send_time = null;
    const stub = fetchStub({ body: JSON.stringify(fixture) });
    const sms = new SmsResource(testConfig(stub));

    const result = await sms.sendSingle({ receptor: "a", line_number: "3000", message: "m" });

    expect(result.send_time).toBeNull();
  });

  it("rejects an invalid datetime in a success response", async () => {
    const fixture = fixtureJson<{
      status: string;
      data: Record<string, unknown>;
    }>("envelopes/sms.send_single.success.json");
    fixture.data.send_time = "not-a-date";
    const stub = fetchStub({ body: JSON.stringify(fixture) });
    const sms = new SmsResource(testConfig(stub));

    await expect(
      sms.sendSingle({ receptor: "a", line_number: "3000", message: "m" }),
    ).rejects.toBeInstanceOf(AdsefidTransportError);
  });
});

describe("partial success is not an error", () => {
  it("returns bulk results with per-receptor failure codes intact", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.send_bulk.partial_success.json");

    const result = await sms.sendBulk({
      receptors: [{ receptor: "a" }, { receptor: "", local_id: "-bad" }],
      message: "m",
      line_number: "3000xxxx",
    });

    expect(result.receptors).toHaveLength(2);
    expect(result.receptors[0]?.status).toBe(1000);
    // 2025 RECEPTOR_BLACKLISTED is a response code, not a message status.
    expect(result.receptors[1]?.status).toBe(2025);
    expect(result.receptors[1]?.message_id).toBeNull();
    expect(result.counts["2025"]).toBe(1);
    expect(result.total_count).toBe(2);
    expect(result.send_time).toBeInstanceOf(Date);
    expect(bodyJson(stub.only()).receptors).toEqual([
      { receptor: "a" },
      { receptor: "", local_id: "-bad" },
    ]);

    // The guards split a WebServiceCode by range, so a caller never compares raw ints.
    const [accepted, rejected] = result.receptors;
    expect(accepted && isWebServiceMessageStatus(accepted.status)).toBe(true);
    expect(accepted && isWebServiceResponseCode(accepted.status)).toBe(false);
    expect(rejected && isWebServiceMessageStatus(rejected.status)).toBe(false);
    expect(rejected && isWebServiceResponseCode(rejected.status)).toBe(true);
  });

  it("returns p2p results with per-message failure codes intact", async () => {
    const { sms, stub } = resourceFor("envelopes/sms.send_p2p.partial_success.json");

    const result = await sms.sendP2P({
      messages: [
        { receptor: "a", message: "x" },
        { receptor: "", message: "" },
      ],
      line_number: "3000xxxx",
    });

    expect(result.messages.map((m) => m.status)).toEqual([1000, 2014]);
    expect(result.send_time).toBeInstanceOf(Date);
    expect(bodyJson(stub.only()).messages).toHaveLength(2);
  });
});

describe("validation rejects before any request is sent", () => {
  let stub: ReturnType<typeof fetchStub>;
  let sms: SmsResource;

  beforeEach(() => {
    stub = fetchStub({ body: fixtureText("envelopes/sms.send_single.success.json") });
    sms = new SmsResource(testConfig(stub));
  });

  const cases: Array<[string, () => Promise<unknown>]> = [
    ["empty receptor", () => sms.sendSingle({ receptor: "", line_number: "3000", message: "m" })],
    ["empty line number", () => sms.sendSingle({ receptor: "a", line_number: "", message: "m" })],
    ["empty message", () => sms.sendSingle({ receptor: "a", line_number: "3000", message: "" })],
    [
      "message over 900 UTF-16 units",
      () => sms.sendSingle({ receptor: "a", line_number: "3000", message: "x".repeat(901) }),
    ],
    [
      "invalid local id",
      () => sms.sendSingle({ receptor: "a", line_number: "3000", message: "m", local_id: "-bad" }),
    ],
    ["no receptors", () => sms.sendBulk({ receptors: [], message: "m", line_number: "3000" })],
    ["no messages", () => sms.sendP2P({ messages: [], line_number: "3000" })],
    ["status with neither id list", () => sms.getStatus({})],
    ["cancel with neither id list", () => sms.cancel({})],
    ["receive count of zero", () => sms.getReceived({ line_number: "3000", count: 0 })],
    ["receive count over 499", () => sms.getReceived({ line_number: "3000", count: 500 })],
    ["receive with empty line number", () => sms.getReceived({ line_number: "" })],
    [
      "an invalid Date",
      () =>
        sms.sendSingle({
          receptor: "a",
          line_number: "3000",
          message: "m",
          send_time: new Date(Number.NaN),
        }),
    ],
  ];

  it.each(cases)("rejects %s", async (_name, call) => {
    await expect(call()).rejects.toBeInstanceOf(AdsefidValidationError);
    expect(stub.calls).toHaveLength(0);
  });

  it("accepts the receive count boundaries", async () => {
    for (const count of [1, 250, 499]) {
      const local = fetchStub({ body: fixtureText("envelopes/sms.get_received.success.json") });
      await new SmsResource(testConfig(local)).getReceived({ line_number: "3000", count });
      expect(local.calls).toHaveLength(1);
    }
  });

  it("counts distinct ids against the 2000 ceiling", async () => {
    const atLimit = Array.from({ length: 2000 }, (_, i) => `id-${i}`);
    const ok = fetchStub({ body: fixtureText("envelopes/sms.get_status.success.json") });
    await new SmsResource(testConfig(ok)).getStatus({ message_ids: atLimit });
    expect(bodyJson(ok.only())).toEqual({ message_ids: atLimit });

    const tooMany = fetchStub({ body: fixtureText("envelopes/sms.get_status.success.json") });
    await expect(
      new SmsResource(testConfig(tooMany)).getStatus({ message_ids: [...atLimit, "one-more"] }),
    ).rejects.toBeInstanceOf(AdsefidValidationError);
    expect(tooMany.calls).toHaveLength(0);

    // Duplicates collapse, so they cannot push a valid call over the limit.
    const duplicates = fetchStub({ body: fixtureText("envelopes/sms.get_status.success.json") });
    await new SmsResource(testConfig(duplicates)).getStatus({
      message_ids: Array.from({ length: 2050 }, () => "same"),
    });
    expect(duplicates.calls).toHaveLength(1);
  });
});

describe("the client wires up the sms resource", () => {
  it("routes through client.sms", async () => {
    const stub = fetchStub({ body: fixtureText("envelopes/sms.send_single.success.json") });
    const client = new AdsefidClient({
      apiKey: TEST_API_KEY,
      baseUrl: TEST_BASE_URL,
      fetchImpl: stub.fetchImpl,
    });

    await client.sms.sendSingle({ receptor: "a", line_number: "3000", message: "m" });

    expect(stub.only().url).toBe(`${TEST_BASE_URL}/v1/sms/single`);
  });
});

describe.each(["sms", "messenger"] as const)("%s status lookup", (area) => {
  it("sends each list deduplicated once and omits an empty one", async () => {
    const stub = fetchStub({ body: '{"status":"success","data":{"receptors":[]}}' });
    const client = new AdsefidClient(testConfig(stub));

    await client[area].getStatus({ message_ids: ["a", "b", "a"], local_ids: ["l", "l"] });
    await client[area].getStatus({ message_ids: [], local_ids: ["l"] });

    expect(stub.calls.map((call) => bodyJson(call))).toEqual([
      { message_ids: ["a", "b"], local_ids: ["l"] },
      { local_ids: ["l"] },
    ]);
  });

  it.each([0, 2000, 2001])("checks the combined distinct limit: %i", async (count) => {
    const ids = Array.from(
      { length: count },
      (_, i) => `0195ff8c-55aa-7e74-a337-${String(i).padStart(12, "0")}`,
    );
    const stub = fetchStub({ body: '{"status":"success","data":{"receptors":[]}}' });
    const client = new AdsefidClient(
      testConfig(stub, { baseUrl: "https://api.test/webservice/api/" }),
    );
    const message_ids = ids.slice(0, Math.ceil(count / 2));
    const local_ids = ids.slice(Math.ceil(count / 2));
    const call = client[area].getStatus({
      message_ids: [...message_ids, ...message_ids],
      local_ids,
    });
    if (count === 0 || count > 2000) {
      await expect(call).rejects.toBeInstanceOf(AdsefidValidationError);
      expect(stub.calls).toHaveLength(0);
    } else {
      expect((await call).receptors).toEqual([]);
      expect(stub.only().method).toBe("QUERY");
      expect(stub.only().url).toBe(`https://api.test/webservice/api/v1/${area}/status`);
      expect(bodyJson(stub.only())).toEqual({ message_ids, local_ids });
    }
  });
});
