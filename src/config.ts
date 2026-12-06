import { AdsefidValidationError } from "./errors.js";

declare const __ADSEFID_SDK_VERSION__: string;

/** Options accepted by `new AdsefidClient(...)`. */
export interface AdsefidClientOptions {
  /** Secret API key, sent as the `X-API-KEY` header on every request. */
  apiKey: string;
  /** Default `"https://api.adsefid.com"`. */
  baseUrl?: string;
  /** Override the `fetch` implementation used for all HTTP calls (e.g. for testing). */
  fetchImpl?: typeof fetch;
  /** Per-request timeout in milliseconds, at most `2147483647`. Default `30000`. */
  timeoutMs?: number;
  /** Value sent in the `User-Agent` header. Defaults to `adsefid-js/<SDK_VERSION>`. */
  userAgent?: string;
}

export const DEFAULT_BASE_URL = "https://api.adsefid.com";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const MAX_TIMEOUT_MS = 2_147_483_647;
const SDK_VERSION =
  typeof __ADSEFID_SDK_VERSION__ === "undefined" ? "0+unknown" : __ADSEFID_SDK_VERSION__;
export const DEFAULT_USER_AGENT = `adsefid-js/${SDK_VERSION}`;

export interface ResolvedAdsefidClientOptions {
  apiKey: string;
  baseUrl: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  userAgent: string;
}

function assertAbsoluteHttpUrl(baseUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new AdsefidValidationError("baseUrl must be an absolute http(s) URL", "baseUrl");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AdsefidValidationError("baseUrl must be an absolute http(s) URL", "baseUrl");
  }
  if (parsed.search !== "" || parsed.hash !== "" || /[?#]/u.test(baseUrl)) {
    throw new AdsefidValidationError("baseUrl must not contain a query or fragment", "baseUrl");
  }
}

// Resolved per call rather than captured at construction, so a runtime or test that
// replaces `globalThis.fetch` later is honoured, and `fetch` is never invoked with a
// receiver other than the global object.
const globalFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export function resolveClientOptions(options: AdsefidClientOptions): ResolvedAdsefidClientOptions {
  // Fail here rather than letting a blank key surface later as a confusing 401
  // from the service. The sibling SDKs reject it at construction too.
  if (typeof options.apiKey !== "string" || options.apiKey.trim() === "") {
    throw new AdsefidValidationError("apiKey is required and must be non-blank", "apiKey");
  }
  if (/[\r\n]/u.test(options.apiKey)) {
    throw new AdsefidValidationError("apiKey must contain no line breaks", "apiKey");
  }
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  assertAbsoluteHttpUrl(baseUrl);

  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  if (userAgent.trim() === "" || /[\r\n]/u.test(userAgent)) {
    throw new AdsefidValidationError(
      "userAgent must be non-blank and contain no line breaks",
      "userAgent",
    );
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new AdsefidValidationError(
      `timeoutMs must be a positive number of at most ${MAX_TIMEOUT_MS}`,
      "timeoutMs",
    );
  }

  return {
    apiKey: options.apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    fetchImpl: options.fetchImpl ?? globalFetch,
    timeoutMs,
    userAgent,
  };
}
