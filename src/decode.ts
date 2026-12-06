import type { LineSelector, TemplateParameterType } from "./enums.js";
import type {
  ApiErrorDetails,
  ApiFieldError,
  ApiItemError,
  CancelledMessage,
  CancelResponse,
  TemplateParameters,
  WebServiceCodeCounts,
} from "./models/common.js";
import type {
  BulkMessengerReceptorResult,
  P2PMessengerReceptorResult,
  SendBulkMessengerResponse,
  SendP2PMessengerResponse,
  SendSingleMessengerResponse,
  SendTemplateMessengerResponse,
  UploadMessengerFileResponse,
} from "./models/messenger.js";
import type {
  BulkSmsReceptorResult,
  GetReceivedSmsResponse,
  GetSmsStatusResponse,
  P2PSmsMessageResult,
  ReceivedSmsMessage,
  SendBulkSmsResponse,
  SendP2PSmsResponse,
  SendSingleSmsResponse,
  SendTemplateSmsResponse,
  SmsStatusReceptor,
} from "./models/sms.js";
import type {
  GetUserInfoResponse,
  GetUserLinesResponse,
  GetUserProfilesResponse,
  GetUserTemplatesResponse,
  UserLine,
  UserMessengerProfile,
  UserTemplate,
} from "./models/user.js";
import { bool, date, list, nullableDate, nullableStr, num, obj, str } from "./wire.js";

function lineSelector(value: unknown, field: string): LineSelector {
  return num(value, field) as LineSelector;
}

function codeCounts(value: unknown, field: string): WebServiceCodeCounts {
  const counts: WebServiceCodeCounts = {};
  for (const [key, count] of Object.entries(obj(value, field))) {
    counts[key] = num(count, `${field}.${key}`);
  }
  return counts;
}

function templateParameters(value: unknown, field: string): TemplateParameters {
  const parameters: TemplateParameters = {};
  for (const [key, parameter] of Object.entries(obj(value, field))) {
    parameters[key] =
      typeof parameter === "number"
        ? num(parameter, `${field}.${key}`)
        : str(parameter, `${field}.${key}`);
  }
  return parameters;
}

function cancelled(value: unknown, field: string): CancelledMessage {
  const o = obj(value, field);
  return {
    message_id: nullableStr(o.message_id, `${field}.message_id`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    status: num(o.status, `${field}.status`),
  };
}

export function decodeCancel(value: unknown): CancelResponse {
  const o = obj(value, "data");
  return {
    cancelled_messages: list(o.cancelled_messages, "cancelled_messages", cancelled),
    failed_to_cancel: list(o.failed_to_cancel, "failed_to_cancel", cancelled),
  };
}

function statusReceptor(value: unknown, field: string): SmsStatusReceptor {
  const o = obj(value, field);
  return {
    message_id: str(o.message_id, `${field}.message_id`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    status: num(o.status, `${field}.status`),
    receptor: str(o.receptor, `${field}.receptor`),
    send_time: nullableDate(o.send_time, `${field}.send_time`),
    delivery_time: nullableDate(o.delivery_time, `${field}.delivery_time`),
  };
}

export function decodeStatus(value: unknown): GetSmsStatusResponse {
  return { receptors: list(obj(value, "data").receptors, "receptors", statusReceptor) };
}

export function decodeSmsSingle(value: unknown): SendSingleSmsResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    local_id: nullableStr(o.local_id, "local_id"),
    status: num(o.status, "status"),
    line_number: str(o.line_number, "line_number"),
    line_selector: lineSelector(o.line_selector, "line_selector"),
    cost: num(o.cost, "cost"),
    receptor: str(o.receptor, "receptor"),
    send_time: nullableDate(o.send_time, "send_time"),
    message_id: str(o.message_id, "message_id"),
    segment_count: num(o.segment_count, "segment_count"),
    hide: bool(o.hide, "hide"),
  };
}

function smsBulkResult(value: unknown, field: string): BulkSmsReceptorResult {
  const o = obj(value, field);
  return {
    message_id: nullableStr(o.message_id, `${field}.message_id`),
    receptor: str(o.receptor, `${field}.receptor`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    status: num(o.status, `${field}.status`),
    hide: bool(o.hide, `${field}.hide`),
    cost: num(o.cost, `${field}.cost`),
  };
}

export function decodeSmsBulk(value: unknown): SendBulkSmsResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    receptors: list(o.receptors, "receptors", smsBulkResult),
    message: str(o.message, "message"),
    segment_count: num(o.segment_count, "segment_count"),
    send_time: nullableDate(o.send_time, "send_time"),
    line_number: str(o.line_number, "line_number"),
    line_selector: lineSelector(o.line_selector, "line_selector"),
    counts: codeCounts(o.counts, "counts"),
    total_count: num(o.total_count, "total_count"),
    total_cost: num(o.total_cost, "total_cost"),
  };
}

function smsP2PResult(value: unknown, field: string): P2PSmsMessageResult {
  const o = obj(value, field);
  return {
    message_id: nullableStr(o.message_id, `${field}.message_id`),
    receptor: str(o.receptor, `${field}.receptor`),
    status: num(o.status, `${field}.status`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    message: str(o.message, `${field}.message`),
    hide: bool(o.hide, `${field}.hide`),
    segment_count: num(o.segment_count, `${field}.segment_count`),
    cost: num(o.cost, `${field}.cost`),
  };
}

export function decodeSmsP2P(value: unknown): SendP2PSmsResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    messages: list(o.messages, "messages", smsP2PResult),
    send_time: nullableDate(o.send_time, "send_time"),
    line_number: str(o.line_number, "line_number"),
    line_selector: lineSelector(o.line_selector, "line_selector"),
    total_cost: num(o.total_cost, "total_cost"),
    counts: codeCounts(o.counts, "counts"),
  };
}

export function decodeSmsTemplate(value: unknown): SendTemplateSmsResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    message_id: str(o.message_id, "message_id"),
    status: num(o.status, "status"),
    local_id: nullableStr(o.local_id, "local_id"),
    line_number: str(o.line_number, "line_number"),
    template_id: str(o.template_id, "template_id"),
    send_time: nullableDate(o.send_time, "send_time"),
    expiry_date: nullableDate(o.expiry_date, "expiry_date"),
    line_selector: lineSelector(o.line_selector, "line_selector"),
    cost: num(o.cost, "cost"),
    receptor: str(o.receptor, "receptor"),
    message: str(o.message, "message"),
    segment_count: num(o.segment_count, "segment_count"),
    parameters: templateParameters(o.parameters, "parameters"),
  };
}

function receivedMessage(value: unknown, field: string): ReceivedSmsMessage {
  const o = obj(value, field);
  return {
    message: str(o.message, `${field}.message`),
    line_number: str(o.line_number, `${field}.line_number`),
    receive_date: date(o.receive_date, `${field}.receive_date`),
    sender: str(o.sender, `${field}.sender`),
  };
}

export function decodeSmsReceived(value: unknown): GetReceivedSmsResponse {
  return { messages: list(obj(value, "data").messages, "messages", receivedMessage) };
}

export function decodeMessengerSingle(value: unknown): SendSingleMessengerResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    message_id: str(o.message_id, "message_id"),
    status: num(o.status, "status"),
    receptor: str(o.receptor, "receptor"),
    local_id: nullableStr(o.local_id, "local_id"),
    hide: bool(o.hide, "hide"),
    cost: num(o.cost, "cost"),
    send_time: nullableDate(o.send_time, "send_time"),
    profile: str(o.profile, "profile"),
    messenger: str(o.messenger, "messenger"),
  };
}

function messengerBulkResult(value: unknown, field: string): BulkMessengerReceptorResult {
  const o = obj(value, field);
  return {
    message_id: nullableStr(o.message_id, `${field}.message_id`),
    receptor: str(o.receptor, `${field}.receptor`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    hide: bool(o.hide, `${field}.hide`),
    status: num(o.status, `${field}.status`),
    cost: num(o.cost, `${field}.cost`),
  };
}

export function decodeMessengerBulk(value: unknown): SendBulkMessengerResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    receptors: list(o.receptors, "receptors", messengerBulkResult),
    message: str(o.message, "message"),
    send_time: nullableDate(o.send_time, "send_time"),
    total_count: num(o.total_count, "total_count"),
    total_cost: num(o.total_cost, "total_cost"),
    counts: codeCounts(o.counts, "counts"),
    profile: str(o.profile, "profile"),
    messenger: str(o.messenger, "messenger"),
  };
}

function messengerP2PResult(value: unknown, field: string): P2PMessengerReceptorResult {
  const o = obj(value, field);
  return {
    message_id: nullableStr(o.message_id, `${field}.message_id`),
    receptor: str(o.receptor, `${field}.receptor`),
    message: str(o.message, `${field}.message`),
    local_id: nullableStr(o.local_id, `${field}.local_id`),
    hide: bool(o.hide, `${field}.hide`),
    status: num(o.status, `${field}.status`),
    cost: num(o.cost, `${field}.cost`),
  };
}

export function decodeMessengerP2P(value: unknown): SendP2PMessengerResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    receptors: list(o.receptors, "receptors", messengerP2PResult),
    send_time: nullableDate(o.send_time, "send_time"),
    total_count: num(o.total_count, "total_count"),
    total_cost: num(o.total_cost, "total_cost"),
    counts: codeCounts(o.counts, "counts"),
    profile: str(o.profile, "profile"),
    messenger: str(o.messenger, "messenger"),
  };
}

export function decodeMessengerFile(value: unknown): UploadMessengerFileResponse {
  return { file_id: str(obj(value, "data").file_id, "file_id") };
}

export function decodeMessengerTemplate(value: unknown): SendTemplateMessengerResponse {
  const o = obj(value, "data");
  return {
    group_id: str(o.group_id, "group_id"),
    message_id: str(o.message_id, "message_id"),
    status: num(o.status, "status"),
    local_id: nullableStr(o.local_id, "local_id"),
    template_id: str(o.template_id, "template_id"),
    send_time: nullableDate(o.send_time, "send_time"),
    expiry_date: nullableDate(o.expiry_date, "expiry_date"),
    cost: num(o.cost, "cost"),
    receptor: str(o.receptor, "receptor"),
    message: str(o.message, "message"),
    profile: str(o.profile, "profile"),
    messenger: str(o.messenger, "messenger"),
    parameters: templateParameters(o.parameters, "parameters"),
  };
}

export function decodeUserInfo(value: unknown): GetUserInfoResponse {
  const o = obj(value, "data");
  return {
    name: str(o.name, "name"),
    company_name: nullableStr(o.company_name, "company_name"),
    credit_left: num(o.credit_left, "credit_left"),
    email: nullableStr(o.email, "email"),
    phone: nullableStr(o.phone, "phone"),
    account_status: str(o.account_status, "account_status"),
  };
}

function userLine(value: unknown, field: string): UserLine {
  const o = obj(value, field);
  return {
    line_number: str(o.line_number, `${field}.line_number`),
    line_selector: lineSelector(o.line_selector, `${field}.line_selector`),
    line_name: str(o.line_name, `${field}.line_name`),
    enabled: bool(o.enabled, `${field}.enabled`),
  };
}

export function decodeUserLines(value: unknown): GetUserLinesResponse {
  return list(value, "data", userLine);
}

function userProfile(value: unknown, field: string): UserMessengerProfile {
  const o = obj(value, field);
  return {
    id: str(o.id, `${field}.id`),
    name: str(o.name, `${field}.name`),
    messenger: str(o.messenger, `${field}.messenger`),
  };
}

export function decodeUserProfiles(value: unknown): GetUserProfilesResponse {
  return list(value, "data", userProfile);
}

function templateParameterTypes(
  value: unknown,
  field: string,
): Record<string, TemplateParameterType> {
  const types: Record<string, TemplateParameterType> = {};
  for (const [key, type] of Object.entries(obj(value, field))) {
    types[key] = str(type, `${field}.${key}`);
  }
  return types;
}

function userTemplate(value: unknown, field: string): UserTemplate {
  const o = obj(value, field);
  return {
    template_id: str(o.template_id, `${field}.template_id`),
    content: str(o.content, `${field}.content`),
    parameters: templateParameterTypes(o.parameters, `${field}.parameters`),
    state: str(o.state, `${field}.state`),
    description: nullableStr(o.description, `${field}.description`),
    created_at: date(o.created_at, `${field}.created_at`),
    updated_at: date(o.updated_at, `${field}.updated_at`),
  };
}

export function decodeUserTemplates(value: unknown): GetUserTemplatesResponse {
  const o = obj(value, "data");
  return {
    items: list(o.items, "items", userTemplate),
    total: num(o.total, "total"),
  };
}

function fieldError(value: unknown, field: string): ApiFieldError {
  const o = obj(value, field);
  const code = num(o.code, `${field}.code`);
  if (!Number.isInteger(code)) {
    throw new Error(`'${field}.code' must be an integer.`);
  }
  return { code, name: str(o.name, `${field}.name`) };
}

function fieldErrors(value: unknown, field: string): Record<string, ApiFieldError> {
  const errors: Record<string, ApiFieldError> = {};
  for (const [key, error] of Object.entries(obj(value, field))) {
    errors[key] = fieldError(error, `${field}.${key}`);
  }
  return errors;
}

function itemError(value: unknown, field: string): ApiItemError {
  const o = obj(value, field);
  return {
    index: num(o.index, `${field}.index`),
    errors: fieldErrors(o.errors, `${field}.errors`),
  };
}

export function decodeErrorDetails(value: unknown): ApiErrorDetails | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  try {
    const o = obj(value, "details");
    const details: ApiErrorDetails = {};
    if (o.errors !== undefined && o.errors !== null) {
      details.errors = fieldErrors(o.errors, "details.errors");
    }
    if (o.items !== undefined && o.items !== null) {
      details.items = list(o.items, "details.items", itemError);
    }
    return details;
  } catch {
    return undefined;
  }
}
