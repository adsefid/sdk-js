import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdsefidValidationError } from "../src/errors.js";
import { MESSENGER_MAX_FILE_SIZE_BYTES } from "../src/models/messenger.js";
import { buildFileFormData } from "../src/multipart.js";
import { MessengerResource } from "../src/resources/messenger.js";
import { bodyJson, fetchStub, TEST_BASE_URL, testConfig } from "./helpers/fetchStub.js";
import { fixtureText } from "./helpers/fixtures.js";

// @types/node 18 (this SDK's floor) does not declare the global `File`, though
// the runtime has it from Node 18 on. Describe just the shape the tests read.
type UploadedFile = Blob & { name: string };

function resourceFor(fixture: string) {
  const stub = fetchStub({ body: fixtureText(fixture) });
  return { messenger: new MessengerResource(testConfig(stub)), stub };
}

describe("request building", () => {
  it("sends a single message with only the fields that were supplied", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.send_single.success.json");

    const result = await messenger.sendSingle({
      message: "hi",
      receptor: "98912xxxxxxx",
      profile: "profile-1",
    });

    const call = stub.only();
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${TEST_BASE_URL}/v1/messenger/single`);
    for (const key of ["hide", "file_id", "send_time", "local_id"]) {
      expect(bodyJson(call)).not.toHaveProperty(key);
    }
    expect(result.send_time).toBeInstanceOf(Date);
  });

  const scheduledRequests: Array<
    [string, string, (messenger: MessengerResource, date: Date) => Promise<unknown>, string]
  > = [
    [
      "single send_time",
      "envelopes/messenger.send_single.success.json",
      (messenger, date) =>
        messenger.sendSingle({ message: "m", receptor: "a", profile: "p", send_time: date }),
      "send_time",
    ],
    [
      "bulk send_time",
      "envelopes/messenger.send_bulk.success.json",
      (messenger, date) =>
        messenger.sendBulk({
          receptors: [{ receptor: "a" }],
          message: "m",
          profile: "p",
          send_time: date,
        }),
      "send_time",
    ],
    [
      "p2p send_time",
      "envelopes/messenger.send_p2p.partial_success.json",
      (messenger, date) =>
        messenger.sendP2P({
          receptors: [{ receptor: "a", message: "m" }],
          profile: "p",
          send_time: date,
        }),
      "send_time",
    ],
    [
      "template expiry_date",
      "envelopes/messenger.send_template.success.json",
      (messenger, date) =>
        messenger.sendTemplate({
          template_id: "t",
          parameters: {},
          receptor: "a",
          profile: "p",
          expiry_date: date,
        }),
      "expiry_date",
    ],
  ];

  it.each(scheduledRequests)("serializes %s explicitly", async (_name, fixture, call, field) => {
    const { messenger, stub } = resourceFor(fixture);
    const date = new Date("2026-04-04T11:00:00+03:30");

    await call(messenger, date);

    expect(bodyJson(stub.only())[field]).toBe(date.toISOString());
  });

  it("builds the status query", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.get_status.success.json");

    const result = await messenger.getStatus({ message_ids: ["m1"], local_ids: ["l1"] });

    expect(stub.only().method).toBe("QUERY");
    expect(bodyJson(stub.only())).toEqual({ message_ids: ["m1"], local_ids: ["l1"] });
    expect(result.receptors[0]?.send_time).toBeInstanceOf(Date);
    expect(result.receptors[0]?.delivery_time).toBeInstanceOf(Date);
  });

  it("keeps leading zeros in template parameters", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.send_template.success.json");

    const result = await messenger.sendTemplate({
      template_id: "invoice_notice",
      parameters: { invoice: "001234", amount: 2 },
      receptor: "98912xxxxxxx",
      profile: "p",
    });

    expect(bodyJson(stub.only()).parameters).toEqual({ invoice: "001234", amount: 2 });
    expect(result.send_time).toBeInstanceOf(Date);
    expect(result.expiry_date).toBeInstanceOf(Date);
  });
});

describe("partial success is not an error", () => {
  it("returns bulk results with per-receptor failure codes intact", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.send_bulk.partial_success.json");

    const result = await messenger.sendBulk({
      receptors: [{ receptor: "a" }, { receptor: "", local_id: "-bad" }],
      message: "m",
      profile: "p",
    });

    expect(result.receptors.map((r) => r.status)).toEqual([1000, 2025]);
    expect(result.receptors[1]?.message_id).toBeNull();
    expect(result.counts["2025"]).toBe(1);
    expect(result.send_time).toBeInstanceOf(Date);
    expect(bodyJson(stub.only()).receptors).toHaveLength(2);
  });

  it("returns p2p results with per-receptor failure codes intact", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.send_p2p.partial_success.json");

    const result = await messenger.sendP2P({
      receptors: [
        { receptor: "a", message: "m" },
        { receptor: "", message: "" },
      ],
      profile: "p",
    });

    expect(result.receptors.map((r) => r.status)).toEqual([1000, 2014]);
    expect(result.send_time).toBeInstanceOf(Date);
    expect(bodyJson(stub.only()).receptors).toHaveLength(2);
  });
});

describe("file upload", () => {
  it("posts a FormData with the file under the documented field name", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.upload_file.success.json");

    const result = await messenger.uploadFile({
      file: new Blob(["file-contents-here"]),
      filename: "invoice.pdf",
      contentType: "application/pdf",
    });

    const call = stub.only();
    expect(call.url).toBe(`${TEST_BASE_URL}/v1/messenger/file`);
    // Assert on the FormData object, not on serialized bytes: `fetch` picks the
    // multipart boundary itself, so a byte comparison would be meaningless.
    expect(call.body).toBeInstanceOf(FormData);
    const uploaded = (call.body as FormData).get("file") as UploadedFile;
    expect(uploaded.name).toBe("invoice.pdf");
    expect(uploaded.type).toBe("application/pdf");
    expect(await uploaded.text()).toBe("file-contents-here");

    expect(result.file_id).toBeTruthy();
  });

  it("does not set Content-Type itself, so fetch can add the boundary", async () => {
    const { messenger, stub } = resourceFor("envelopes/messenger.upload_file.success.json");

    await messenger.uploadFile({
      file: new Blob(["x"]),
      filename: "a.txt",
      contentType: "text/plain",
    });

    expect(stub.only().headers).not.toHaveProperty("Content-Type");
  });

  describe("buildFileFormData accepts every documented source", () => {
    it("a Blob", async () => {
      const form = await buildFileFormData({
        file: new Blob(["blob"]),
        filename: "a.png",
        contentType: "image/png",
      });
      const file = form.get("file") as UploadedFile;
      expect(await file.text()).toBe("blob");
      expect(file.type).toBe("image/png");
    });

    it("an ArrayBuffer", async () => {
      const form = await buildFileFormData({
        file: new TextEncoder().encode("buffer").buffer as ArrayBuffer,
        filename: "b.bin",
        contentType: "application/octet-stream",
      });
      const file = form.get("file") as UploadedFile;
      expect(await file.text()).toBe("buffer");
      expect(file.name).toBe("b.bin");
    });

    it.each([
      ["a Uint8Array", new TextEncoder().encode("bytes")],
      ["a Node.js Buffer", Buffer.from("bytes")],
      ["a view into a larger buffer", new TextEncoder().encode("__bytes__").subarray(2, -2)],
    ])("%s, uploading only the viewed bytes", async (_name, bytes) => {
      const form = await buildFileFormData({
        file: bytes,
        filename: "e.png",
        contentType: "image/png",
      });
      const file = form.get("file") as UploadedFile;
      expect(await file.text()).toBe("bytes");
      expect(file.type).toBe("image/png");
    });

    it("a ReadableStream", async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("stream"));
          controller.close();
        },
      });

      const form = await buildFileFormData({
        file: stream,
        filename: "c.txt",
        contentType: "text/plain",
      });
      const file = form.get("file") as UploadedFile;
      expect(await file.text()).toBe("stream");
    });

    it("rejects content above 15 MiB inclusive", async () => {
      const atLimit = new Blob([new Uint8Array(MESSENGER_MAX_FILE_SIZE_BYTES)]);
      const form = await buildFileFormData({
        file: atLimit,
        filename: "a.mp4",
        contentType: "video/mp4",
      });
      expect((form.get("file") as UploadedFile).size).toBe(MESSENGER_MAX_FILE_SIZE_BYTES);

      await expect(
        buildFileFormData({
          file: new Uint8Array(MESSENGER_MAX_FILE_SIZE_BYTES + 1),
          filename: "a.mp4",
          contentType: "video/mp4",
        }),
      ).rejects.toBeInstanceOf(AdsefidValidationError);
    });

    it("stops reading a stream as soon as it exceeds the limit", async () => {
      const chunk = new Uint8Array(MESSENGER_MAX_FILE_SIZE_BYTES / 2 + 1);
      let pulls = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          controller.enqueue(chunk);
        },
      });

      await expect(
        buildFileFormData({ file: stream, filename: "a.mp4", contentType: "video/mp4" }),
      ).rejects.toBeInstanceOf(AdsefidValidationError);
      expect(pulls).toBe(2);
    });

    it("accepts a stream of exactly 15 MiB", async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(MESSENGER_MAX_FILE_SIZE_BYTES));
          controller.close();
        },
      });

      const form = await buildFileFormData({
        file: stream,
        filename: "a.mp4",
        contentType: "video/mp4",
      });

      expect((form.get("file") as UploadedFile).size).toBe(MESSENGER_MAX_FILE_SIZE_BYTES);
    });

    it("checks a Uint8Array's length before copying it", async () => {
      const bytes = new Uint8Array(MESSENGER_MAX_FILE_SIZE_BYTES + 1);
      const slice = vi.spyOn(bytes, "slice");

      await expect(
        buildFileFormData({ file: bytes, filename: "a.mp4", contentType: "video/mp4" }),
      ).rejects.toBeInstanceOf(AdsefidValidationError);
      expect(slice).not.toHaveBeenCalled();
    });
  });
});

describe("validation rejects before any request is sent", () => {
  let stub: ReturnType<typeof fetchStub>;
  let messenger: MessengerResource;

  beforeEach(() => {
    stub = fetchStub({ body: fixtureText("envelopes/messenger.send_single.success.json") });
    messenger = new MessengerResource(testConfig(stub));
  });

  const cases: Array<[string, () => Promise<unknown>]> = [
    ["empty message", () => messenger.sendSingle({ message: "", receptor: "a", profile: "p" })],
    ["empty profile", () => messenger.sendSingle({ message: "m", receptor: "a", profile: "" })],
    [
      "message over 4000 units",
      () => messenger.sendSingle({ message: "x".repeat(4001), receptor: "a", profile: "p" }),
    ],
    ["no receptors", () => messenger.sendBulk({ receptors: [], message: "m", profile: "p" })],
    ["cancel with neither id list", () => messenger.cancel({})],
    ["status with neither id list", () => messenger.getStatus({})],
    [
      "upload with an empty filename",
      () =>
        messenger.uploadFile({ file: new Blob(["x"]), filename: "", contentType: "text/plain" }),
    ],
  ];

  it.each(cases)("rejects %s", async (_name, call) => {
    await expect(call()).rejects.toBeInstanceOf(AdsefidValidationError);
    expect(stub.calls).toHaveLength(0);
  });
});
