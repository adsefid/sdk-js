import type { ResolvedAdsefidClientOptions } from "../config.js";
import { dateToWire } from "../dates.js";
import {
  decodeCancel,
  decodeMessengerBulk,
  decodeMessengerFile,
  decodeMessengerP2P,
  decodeMessengerSingle,
  decodeMessengerTemplate,
  decodeStatus,
} from "../decode.js";
import { type CallOptions, sendRequest } from "../http.js";
import type {
  CancelMessengerRequest,
  CancelMessengerResponse,
  GetMessengerStatusQuery,
  GetMessengerStatusResponse,
  SendBulkMessengerRequest,
  SendBulkMessengerResponse,
  SendP2PMessengerRequest,
  SendP2PMessengerResponse,
  SendSingleMessengerRequest,
  SendSingleMessengerResponse,
  SendTemplateMessengerRequest,
  SendTemplateMessengerResponse,
  UploadMessengerFileResponse,
} from "../models/messenger.js";
import { buildFileFormData, type UploadableFile } from "../multipart.js";
import {
  assertMaxLength,
  assertNonEmptyArray,
  assertRequired,
  assertValidLocalId,
  buildIdLookupBody,
  LIMITS,
} from "../validation.js";
import { mapResponse } from "../wire.js";

/** Params for `client.messenger.uploadFile` — `POST /v1/messenger/file` (doc §5.4). */
export interface UploadMessengerFileParams {
  file: UploadableFile;
  filename: string;
  /** MIME type of the file, for example `"application/pdf"`. */
  contentType: string;
}

/** Messenger (Rubika/Bale/etc.) endpoints — accessed via `client.messenger`. */
export class MessengerResource {
  public constructor(private readonly config: ResolvedAdsefidClientOptions) {}

  /** POST /v1/messenger/single — doc §5.1 */
  public async sendSingle(
    request: SendSingleMessengerRequest,
    options?: CallOptions,
  ): Promise<SendSingleMessengerResponse> {
    assertRequired(request.message, "message");
    assertMaxLength(request.message, LIMITS.messengerMessageMaxLength, "message");
    assertRequired(request.receptor, "receptor");
    assertRequired(request.profile, "profile");
    assertValidLocalId(request.local_id, "local_id");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/messenger/single",
        jsonBody: { ...request, send_time: dateToWire(request.send_time, "send_time") },
      },
      options,
    );

    return mapResponse("/v1/messenger/single", () => decodeMessengerSingle(response));
  }

  /** POST /v1/messenger/bulk — item errors are returned in the partial response (doc §5.2). */
  public async sendBulk(
    request: SendBulkMessengerRequest,
    options?: CallOptions,
  ): Promise<SendBulkMessengerResponse> {
    assertNonEmptyArray(request.receptors, "receptors");
    assertRequired(request.message, "message");
    assertMaxLength(request.message, LIMITS.messengerMessageMaxLength, "message");
    assertRequired(request.profile, "profile");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/messenger/bulk",
        jsonBody: { ...request, send_time: dateToWire(request.send_time, "send_time") },
      },
      options,
    );

    return mapResponse("/v1/messenger/bulk", () => decodeMessengerBulk(response));
  }

  /** POST /v1/messenger/p2p — item errors are returned in the partial response (doc §5.3). */
  public async sendP2P(
    request: SendP2PMessengerRequest,
    options?: CallOptions,
  ): Promise<SendP2PMessengerResponse> {
    assertNonEmptyArray(request.receptors, "receptors");
    assertRequired(request.profile, "profile");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/messenger/p2p",
        jsonBody: { ...request, send_time: dateToWire(request.send_time, "send_time") },
      },
      options,
    );

    return mapResponse("/v1/messenger/p2p", () => decodeMessengerP2P(response));
  }

  /** POST /v1/messenger/file — doc §5.4 */
  public async uploadFile(
    params: UploadMessengerFileParams,
    options?: CallOptions,
  ): Promise<UploadMessengerFileResponse> {
    assertRequired(params.file, "file");
    assertRequired(params.filename, "filename");
    assertRequired(params.contentType, "contentType");
    const formData = await buildFileFormData(params);

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/messenger/file",
        formBody: formData,
      },
      options,
    );

    return mapResponse("/v1/messenger/file", () => decodeMessengerFile(response));
  }

  /** POST /v1/messenger/cancel — doc §5.5 */
  public async cancel(
    request: CancelMessengerRequest,
    options?: CallOptions,
  ): Promise<CancelMessengerResponse> {
    buildIdLookupBody(request, LIMITS.combinedCancelIdsMax);

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/messenger/cancel",
        jsonBody: request,
      },
      options,
    );

    return mapResponse("/v1/messenger/cancel", () => decodeCancel(response));
  }

  /** POST /v1/messenger/template — doc §5.6 */
  public async sendTemplate(
    request: SendTemplateMessengerRequest,
    options?: CallOptions,
  ): Promise<SendTemplateMessengerResponse> {
    assertRequired(request.template_id, "template_id");
    assertRequired(request.parameters, "parameters");
    assertRequired(request.receptor, "receptor");
    assertRequired(request.profile, "profile");
    assertValidLocalId(request.local_id, "local_id");

    const response = await sendRequest(
      this.config,
      {
        method: "POST",
        path: "/v1/messenger/template",
        jsonBody: { ...request, expiry_date: dateToWire(request.expiry_date, "expiry_date") },
      },
      options,
    );

    return mapResponse("/v1/messenger/template", () => decodeMessengerTemplate(response));
  }

  /** QUERY /v1/messenger/status — up to 2,000 distinct IDs in a JSON body (doc §5.7). */
  public async getStatus(
    query: GetMessengerStatusQuery,
    options?: CallOptions,
  ): Promise<GetMessengerStatusResponse> {
    const jsonBody = buildIdLookupBody(query, LIMITS.combinedStatusIdsMax);

    const response = await sendRequest(
      this.config,
      {
        method: "QUERY",
        path: "/v1/messenger/status",
        jsonBody,
      },
      options,
    );

    return mapResponse("/v1/messenger/status", () => decodeStatus(response));
  }
}
