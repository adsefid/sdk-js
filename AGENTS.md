# AGENTS.md — @adsefid/sdk

## Scope

This repository is the JavaScript/TypeScript client SDK for the adsefid.com SMS Web Service API
(package: `@adsefid/sdk`), standalone and independently versioned and published with its own
`package.json`. Equivalent SDKs exist for the same API in sibling repositories (`sdk-dotnet`,
`sdk-php`, `sdk-python`, `sdk-go`); a behavior change here should generally be considered for
parity there.

## Source of truth

The API surface (endpoints, field names, types, validation rules, enums, example payloads,
webhook behavior) is defined by the published adsefid.com SMS Web Service API documentation.
This SDK is verified against doc version v1.15.0 (release date 2026-10-28). Before changing any
endpoint, request/response model, or enum, re-read the relevant documentation. The SDK follows
independent Semantic Versioning from `package.json`; never copy the API-document version into
package metadata. Record both versions in the README.

A small number of facts below are empirically observed behaviors of the live API that are easy
to get wrong from a literal reading of the documentation's prose or pseudo-code. Trust these
notes over an ambiguous doc reading:

- Webhook signatures are plain Base64, not hex-then-Base64. The signature is HMAC-SHA256 over
  the literal string "{timestamp}.{raw_body}", and the raw digest bytes are Base64-encoded
  directly — there is no intermediate hex-encoding step, even though a literal reading of some
  spec pseudo-code can suggest one. See `src/webhooks/verify.ts`.
- Only documented values get constants; `TemplateState` and `TemplateParameterType` are
  `... | (string & {})` unions so any other wire value is preserved verbatim, never dropped. Add a
  constant only for a value the documentation lists. See `src/enums.ts`.
- `error.details` uses the shared typed `ApiErrorDetails` shape: optional `errors` maps field names
  to `{code,name}`, and optional `items` carries indexed bulk/P2P errors.
  Keep numeric codes forward-compatible.
- `line_selector` is required when the account has two or more lines with the same number. Without
  it the service answers `INVALID_LINE_SELECTOR` (2017) on `line_selector`. A selector that matches
  no line returns `LINE_NOT_FOUND` (2002).
- Status lookups use `QUERY` with JSON arrays, with at most 2,000 distinct message/local IDs
  combined. Unmatched cancellation IDs stay in `failed_to_cancel` with status 2046 or 2029;
  a missing local ID match has a null message ID. Preserve unknown per-item codes.
- Timestamps carry up to 7 fractional digits (`2026-09-19T11:43:10.4030292+03:30`) and mixed offsets;
  parsers must accept both.
- Bulk/P2P item validation happens in the API. Validate request-level fields locally, but send item
  values unchanged so valid siblings can still succeed.

If you find another such mismatch, prefer the documented/observed live behavior over ambiguous
doc prose, and leave a comment explaining why the code doesn't match the doc text.

## Architecture map

```
src/
  index.ts                 the single barrel export — every public symbol comes from here
  client.ts                AdsefidClient: constructs config, owns .sms/.messenger/.user
  config.ts                AdsefidClientOptions type + resolveClientOptions() defaults
  wire.ts                  mapResponse() and the strict readers (str/num/bool/obj/list/date...) that throw on a bad shape
  decode.ts                one decoder per response model, built from the wire readers, plus error.details decoding
  http.ts                  sendRequest(): builds fetch call, applies timeout, parses envelope, throws typed errors
  multipart.ts             buildFileFormData(): Blob/ArrayBuffer/ReadableStream -> FormData with field "file"
  validation.ts            LIMITS (every request bound) + LOCAL_ID_PATTERN + assert* pre-flight checks
  errors.ts                AdsefidError hierarchy
  enums.ts                 LineSelector, WebServiceMessageStatus, WebServiceResponseCode (+ HTTP status map),
                            TemplateState, TemplateParameterType, WebServiceStatus — all `as const` objects —
                            plus the isWebServiceMessageStatus/isWebServiceResponseCode guards for per-item status
  resources/sms.ts         SmsResource: sendSingle, sendBulk, sendP2P, sendTemplate, getStatus, cancel, getReceived
  resources/messenger.ts   MessengerResource: sendSingle, sendBulk, sendP2P, uploadFile, cancel, sendTemplate, getStatus
  resources/user.ts        UserResource: getInfo, getLines, getProfiles, getTemplates
  models/common.ts         ApiEnvelope, typed API error details, CancelRequest/Response, WebServiceCodeCounts, etc.
  models/sms.ts            request/response types for all 7 SMS operations
  models/messenger.ts      request/response types for all 7 Messenger operations
  models/user.ts           request/response types for all 4 User operations
  webhooks/parse.ts        header/freshness checks, error messages, and typed payload parsing
  webhooks/verify.ts       verifyAndParseWebhook() — async, Web Crypto HMAC-SHA256 + timestamp check
  webhooks/events.ts       WebhookEvent union + ReceiveWebhookEvent/StatusWebhookEvent/MessengerStatusWebhookEvent
  webhooks/headers.ts      WEBHOOK_HEADERS/WEBHOOK_HEADERS_LOWERCASE/WEBHOOK_EVENT_TYPES constants — use instead of typing header/type strings
```

## Supported runtimes

Node.js 22+, Bun 1.2+, and Deno 2.0+ are all first-class. CI runs the whole Vitest suite on Node 22,
24 and 26, Bun and Deno (`npm run test:bun`, `npm run test:deno`), smoke-tests the built package on each
(`tests/runtime/smoke.mjs`, which imports by package name so the `exports` map is exercised), and
checks the package shape with publint and are-the-types-wrong (`npm run check:package`). The
Deno 2.0 floor job runs only the smoke test, because Vitest/Vite need a newer Deno than the SDK
does. Before
handing off a change, run `make runtimes` and `make check-package`.

- One package, one entry point, Web-standard APIs only: `fetch`, `Request`/`Response`,
  `FormData`, `Blob`, `ReadableStream`, `AbortController`, `TextEncoder`/`TextDecoder`,
  `crypto.subtle`, `atob`/`btoa`, timers. `tsconfig.json` compiles `src/` with `types: []` and the
  DOM lib, so a Node API does not typecheck; `tests/portability.test.ts` also walks the import
  graph from `src/index.ts` and rejects `node:` imports, `Buffer`, and `process`. Never add a
  runtime-specific entry point or subpath export.
- Never let a Node-only type (`Buffer`, `NodeJS.*`) reach a public signature: consumers on Bun,
  Deno, and edge runtimes must not need `@types/node`. Accept `Uint8Array`/`ArrayBuffer` instead.
- Call the configured `fetch` detached, never as a method of another object, and resolve the
  global `fetch` at call time.
- Do not assert exact `Blob.type` strings for `text/*` in tests: Bun appends `;charset=utf-8`.
- `verifyAndParseWebhook` is async because Web Crypto is. The sibling SDKs expose a synchronous
  function with the same contract (inputs, check order, error cases); that difference is the
  language idiom, not a parity gap.

## Adding a new endpoint

1. Add the request/response types to the matching `models/sms.ts`, `models/messenger.ts`, or `models/user.ts`.
2. Add the method to the matching `resources/*.ts` class, following the existing pattern: client-side pre-flight validation first (via `validation.ts` helpers), then a single `sendRequest(...)` call.
3. If it's a new public type or a new resource method's option type, export it from `src/index.ts`.
4. If it introduces a new enum value or a new `WebServiceResponseCode`, add it to `enums.ts` — never inline the raw number/string at the call site.

## Hard rules

- **All enums must preserve unknown wire values.** Keep raw integers/strings without raising
  errors for unnamed values.
- **Every change ships with tests.** `tests/` runs on Vitest (`make test`), a devDependency only —
  the published package keeps its zero runtime dependencies. Endpoint tests are table-driven
  (`it.each`) rather than one function per case. `tsconfig.test.json` type-checks `tests/`
  separately, because `tsconfig.json` pins `rootDir: "src"` for the build.
- **Golden fixtures are shared across all five SDKs.** `tests/fixtures/` is byte-identical to the
  same tree in the sibling repositories. Never edit one in isolation: change it in all five and
  regenerate every `CHECKSUMS.txt`, or `tests/fixtures.test.ts` fails.
- **`__ADSEFID_SDK_VERSION__` is a build-time define.** tsdown injects it, and `vitest.config.ts` has
  to define it too or the User-Agent falls back to `0+unknown`. Assert the `adsefid-js/` prefix in
  tests, never an exact version.
- **Zero runtime dependencies.** Think hard before adding one — native `fetch`, `FormData`, `Blob`, `ReadableStream`, and Web Crypto have covered everything so far. `devDependencies` (`typescript`, `tsdown`, `vitest`, `@types/node`) are fine; keep `@types/node` on the same major as the Node floor in `engines`.
- **No magic string/number literals.** A response code, message status, line selector, template state, or parameter type always comes from `enums.ts`. A validation limit (max length, max count, take range, etc.) lives in the exported `LIMITS` object in `validation.ts`, never as an inline number.
- **No code comments except where a genuinely non-obvious constraint requires one** (e.g. why the webhook signature has no hex step or why `codeName` isn't called `name`).
- **Throw on error, always.** Every resource method throws `AdsefidError` subclasses on failure; never introduce a `Result`/`Either` return wrapper. Partial-success bulk/P2P responses are normal typed returns, not errors — that's an API design choice already baked into the response shape.
- **Datetimes use native `Date` objects.** Serialize request fields explicitly with
  `Date.toISOString()` and deserialize documented response/webhook fields explicitly. Never use a
  global key-based JSON reviver: template parameters and untyped error details can reuse those keys.
  Native `Date` preserves the instant but not the source UTC offset.
- **Template parameter values.** `TemplateParameterValue`/`TemplateParameters` live once in
  `models/common.ts`; `models/sms.ts` and `models/messenger.ts` both import from there. A `number`
  parameter may legitimately travel as a JSON *string* — that is how leading zeros (`"001234"`) and
  exact decimals (`"1.50"`) reach the service intact, since it substitutes a numeric string
  verbatim and JavaScript numbers are IEEE-754 doubles.
- **The webhook secret is Base64.** A webhook endpoint's secret is 32 random bytes shown
  Base64-encoded in the panel, and the service signs with the **decoded** bytes.
  `verifyAndParseWebhook` decodes before keying the HMAC, accepts a `Uint8Array` for a pre-decoded
  key, and hashes the raw body bytes rather than a re-encoded string. Keying the HMAC with the
  UTF-8 bytes of the Base64 string does not verify against the live service.
- **An empty webhook key is rejected** (an empty HMAC key signs anything).
- **Response shapes.** `sendRequest` checks the envelope and that `data` is an object (or an array
  with `expect: "array"`) and returns it as `unknown`; each resource decodes it through a `src/decode.ts`
  decoder inside `mapResponse` (`src/wire.ts`). Every non-nullable field must be present with the
  right JSON type, so a malformed body surfaces as `AdsefidTransportError`, never a bare
  `TypeError` or a silent default. Nullable fields may be absent or null. Every resource method
  takes a trailing `CallOptions` (`{ signal }`).
- **Uploads** require `contentType` and are capped at `MESSENGER_MAX_FILE_SIZE_BYTES` (15 MiB).
- **No retry logic anywhere in this SDK.** Every request is a single attempt.

## Build / typecheck

```bash
npm run build        # tsdown -> dist/ (ESM + CJS + .d.ts/.d.cts)
npx tsc --noEmit      # strict typecheck, no emit
```

## Standalone repo

This directory is meant to become its own git repository with its own `package.json`, `node_modules`, and release cadence. It does not inherit or share tooling with any other repository's Node/TypeScript setup — don't assume a root-level `tsconfig.json`, lint config, or CI pipeline from elsewhere applies here.
