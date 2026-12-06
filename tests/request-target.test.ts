import { describe, expect, it } from "vitest";
import { AdsefidValidationError } from "../src/errors.js";
import { MAX_REQUEST_TARGET_LENGTH } from "../src/http.js";
import { SmsResource } from "../src/resources/sms.js";
import { fetchStub, testConfig } from "./helpers/fetchStub.js";
import { fixtureText } from "./helpers/fixtures.js";

const RECEIVE_PREFIX = "/v1/sms/receive?line_number=";

describe("the 8,000-character request target limit", () => {
  it.each([
    ["no base path", "https://api.test", 0],
    ["a kept base path", "https://api.test/webservice/api", "/webservice/api".length],
  ])("counts path and query exactly with %s", async (_name, baseUrl, basePathLength) => {
    const room = MAX_REQUEST_TARGET_LENGTH - RECEIVE_PREFIX.length - basePathLength;
    const call = async (length: number) => {
      const stub = fetchStub({ body: fixtureText("envelopes/sms.get_received.success.json") });
      const sms = new SmsResource(testConfig(stub, { baseUrl }));
      await sms.getReceived({ line_number: "a".repeat(length) });
      return stub;
    };

    const atLimit = await call(room);
    expect(atLimit.calls).toHaveLength(1);
    expect(new URL(atLimit.only().url).pathname).toContain(
      `${baseUrl.slice("https://api.test".length)}/v1/sms/receive`,
    );

    const refused = fetchStub();
    await expect(
      new SmsResource(testConfig(refused, { baseUrl })).getReceived({
        line_number: "a".repeat(room + 1),
      }),
    ).rejects.toBeInstanceOf(AdsefidValidationError);
    expect(refused.calls).toHaveLength(0);
  });
});
