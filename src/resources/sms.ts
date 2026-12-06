import type { ResolvedAdsefidClientOptions } from "../config.js";
import { dateToWire } from "../dates.js";
import {
  decodeCancel,
  decodeSmsBulk,
  decodeSmsP2P,
  decodeSmsReceived,
  decodeSmsSingle,
  decodeSmsTemplate,
  decodeStatus,
} from "../decode.js";
import { type CallOptions, sendRequest } from "../http.js";
import type {
  CancelSmsRequest,
  CancelSmsResponse,
  GetReceivedSmsQuery,
  GetReceivedSmsResponse,
  GetSmsStatusQuery,
  GetSmsStatusResponse,
  SendBulkSmsRequest,
  SendBulkSmsResponse,
  SendP2PSmsRequest,
  SendP2PSmsResponse,
  SendSingleSmsRequest,
  SendSingleSmsResponse,
  SendTemplateSmsRequest,
  SendTemplateSmsResponse,
} from "../models/sms.js";
import {
  assertInRange,
  assertMaxLength,
  assertNonEmptyArray,
  assertRequired,
  assertValidLocalId,
  buildIdLookupBody,
  LIMITS,
} from "../validation.js";
import { mapResponse } from "../wire.js";

/** SMS endpoints — accessed via `client.sms`. */
export class SmsResource {
  public constructor(private readonly config: ResolvedAdsefidClientOptions) {}

  /** POST /v1/sms/single — doc §4.1 */
  public async sendSingle(
    request: SendSingleSmsRequest,
    options?: CallOptions,
  ): Promise<SendSingleSmsResponse> {
    assertRequired(request.receptor, "receptor");
    assertRequired(request.line_number, "line_number");
    assertRequired(request.message, "message");
    assertMaxLength(request.message, LIMITS.smsMessageMaxLength, "message");
    assertValidLocalId(request.local_id, "local_id");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/sms/single",
        jsonBody: { ...request, send_time: dateToWire(request.send_time, "send_time") },
      },
      options,
    );

    return mapResponse("/v1/sms/single", () => decodeSmsSingle(response));
  }

  /** POST /v1/sms/bulk — item errors are returned in the partial response (doc §4.2). */
  public async sendBulk(
    request: SendBulkSmsRequest,
    options?: CallOptions,
  ): Promise<SendBulkSmsResponse> {
    assertNonEmptyArray(request.receptors, "receptors");
    assertRequired(request.message, "message");
    assertMaxLength(request.message, LIMITS.smsMessageMaxLength, "message");
    assertRequired(request.line_number, "line_number");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/sms/bulk",
        jsonBody: { ...request, send_time: dateToWire(request.send_time, "send_time") },
      },
      options,
    );

    return mapResponse("/v1/sms/bulk", () => decodeSmsBulk(response));
  }

  /** POST /v1/sms/p2p — item errors are returned in the partial response (doc §4.3). */
  public async sendP2P(
    request: SendP2PSmsRequest,
    options?: CallOptions,
  ): Promise<SendP2PSmsResponse> {
    assertNonEmptyArray(request.messages, "messages");
    assertRequired(request.line_number, "line_number");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/sms/p2p",
        jsonBody: { ...request, send_time: dateToWire(request.send_time, "send_time") },
      },
      options,
    );

    return mapResponse("/v1/sms/p2p", () => decodeSmsP2P(response));
  }

  /** POST /v1/sms/template — doc §4.4 */
  public async sendTemplate(
    request: SendTemplateSmsRequest,
    options?: CallOptions,
  ): Promise<SendTemplateSmsResponse> {
    assertRequired(request.template_id, "template_id");
    assertRequired(request.parameters, "parameters");
    assertRequired(request.receptor, "receptor");
    assertRequired(request.line_number, "line_number");
    assertValidLocalId(request.local_id, "local_id");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/sms/template",
        jsonBody: { ...request, expiry_date: dateToWire(request.expiry_date, "expiry_date") },
      },
      options,
    );

    return mapResponse("/v1/sms/template", () => decodeSmsTemplate(response));
  }

  /** QUERY /v1/sms/status — up to 2,000 distinct IDs in a JSON body (doc §4.5). */
  public async getStatus(
    query: GetSmsStatusQuery,
    options?: CallOptions,
  ): Promise<GetSmsStatusResponse> {
    const jsonBody = buildIdLookupBody(query, LIMITS.combinedStatusIdsMax);

    const response = await sendRequest(
      this.config,
      {
        method: "QUERY",
        path: "/v1/sms/status",
        jsonBody,
      },
      options,
    );

    return mapResponse("/v1/sms/status", () => decodeStatus(response));
  }

  /** POST /v1/sms/cancel — doc §4.6 */
  public async cancel(
    request: CancelSmsRequest,
    options?: CallOptions,
  ): Promise<CancelSmsResponse> {
    buildIdLookupBody(request, LIMITS.combinedCancelIdsMax);

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/sms/cancel",
        jsonBody: request,
      },
      options,
    );

    return mapResponse("/v1/sms/cancel", () => decodeCancel(response));
  }

  /** GET /v1/sms/receive — doc §4.7 */
  public async getReceived(
    query: GetReceivedSmsQuery,
    options?: CallOptions,
  ): Promise<GetReceivedSmsResponse> {
    assertRequired(query.line_number, "line_number");
    if (query.count !== undefined) {
      assertInRange(query.count, LIMITS.receiveCountMin, LIMITS.receiveCountMax, "count");
    }

    const response = await sendRequest(
      this.config,
      {
        method: "GET",
        path: "/v1/sms/receive",
        query: {
          line_number: query.line_number,
          count: query.count?.toString(),
          since: dateToWire(query.since, "since"),
        },
      },
      options,
    );

    return mapResponse("/v1/sms/receive", () => decodeSmsReceived(response));
  }
}
