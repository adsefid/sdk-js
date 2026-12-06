# Changelog

## Unreleased

### Changed (stricter validation)
- Success bodies are decoded field by field: a missing non-nullable field or a wrong JSON type is an
  `AdsefidTransportError` instead of being passed through, for every endpoint and for webhook events.
  Datetimes must be `YYYY-MM-DDThh:mm:ss[.f{1,7}](Z|+hh:mm)`.
- `error.details` that does not match the documented shape is dropped (the code and name are kept).
- An `apiKey` containing a line break is rejected at construction, as is a `baseUrl` with a query or
  fragment.
- `timeoutMs` above 2147483647 is rejected (it used to fire after about 1 ms).
- `verifyAndParseWebhook` rejects a `maxAgeSeconds` that is not a finite, non-negative number with
  `AdsefidValidationError` (`NaN` used to disable the freshness check), and compares the signature as
  decoded digest bytes: unpadded or non-Base64 signatures are a mismatch.
- Upload streams are read with a byte counter that stops at 15 MiB plus one byte instead of
  buffering the whole stream first.
- Status lookups and cancellations share one validation path that deduplicates IDs once.

### Breaking
- `contentType` is required by `uploadFile`/`buildFileFormData`.
- `MESSENGER_ALLOWED_MIME_TYPES` is removed (the documented list is not exhaustive).
- `SendP2p*`/`P2pMessenger*` types are renamed `SendP2P*`/`P2PMessenger*`.
- `TemplateState` and `TemplateParameterType` also accept unknown strings, and an unrecognized
  template parameter type is kept in `UserTemplate.parameters` instead of being dropped.
- `GetUserInfoResponse.company_name`, `email` and `phone` are typed `string | null`, as the API allows.
- A non-2xx response without an error envelope now throws `AdsefidApiError` (code `-1`,
  `UNKNOWN_ERROR`; a bare 429 is `AdsefidRateLimitError` with code `2036`, `RATE_LIMITED`), including
  when the body is not JSON. Any 429 is a rate limit.

### Fixed
- Status lookups send JSON arrays in a `QUERY` body, and a GET whose path and query pass 8,000
  characters throws `AdsefidValidationError` instead of reaching the gateway's HTML 414.
- `verifyAndParseWebhook` rejects an empty `Uint8Array` or string secret.
- A malformed success body surfaces as `AdsefidTransportError` instead of a `TypeError`.

### Added
- Every resource method accepts a trailing `{ signal }` (`CallOptions`) to cancel one call.
- Uploads above 15 MiB are rejected locally.
- `timeoutMs` must be a positive finite number.
