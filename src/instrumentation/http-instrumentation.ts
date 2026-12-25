import {
  HttpInstrumentation,
  type HttpInstrumentationConfig,
} from '@opentelemetry/instrumentation-http';
import { isSensitiveKey } from '../security/redaction';

export const DEFAULT_ALLOWED_HEADERS = [
  'accept',
  'content-type',
  'user-agent',
  'x-request-id',
  'traceparent',
] as const;

export const DEFAULT_REDACTED_QUERY_PARAMS = [
  'sig',
  'Signature',
  'AWSAccessKeyId',
  'X-Goog-Signature',
  'X-Amz-Signature',
  'X-Amz-Credential',
  'X-Amz-Security-Token',
  'password',
  'passwd',
  'token',
  'access_token',
  'api_key',
  'secret',
] as const;

export interface ObserveHttpInstrumentationConfig extends HttpInstrumentationConfig {
  /**
   * Extra HTTP header names to capture on spans. Merged with the SDK defaults,
   * normalized to lower case, and filtered through the sensitive-header denylist
   * (authorization, cookie, token, ... are never captured).
   */
  allowedHeaders?: string[];
}

function resolveAllowedHeaders(extra: readonly string[] = []): string[] {
  return Array.from(new Set(
    [...DEFAULT_ALLOWED_HEADERS, ...extra]
      .map((header) => header.toLowerCase().trim())
      .filter((header) => header.length > 0 && !isSensitiveKey(header)),
  ));
}

/**
 * Official OpenTelemetry {@link HttpInstrumentation} with the SDK's safe defaults:
 * - captures only allowlisted, non-sensitive HTTP headers;
 * - redacts sensitive URL query parameters on both client and server spans;
 * - emits outgoing HTTP spans even without a parent span.
 *
 * It is never registered implicitly. Pass it to `observe({ instrumentations: [...] })`
 * and pass `new HttpInstrumentation()` from `@opentelemetry/instrumentation-http`
 * instead if you want the bare upstream defaults.
 */
export class ObserveHttpInstrumentation extends HttpInstrumentation {
  constructor(config: ObserveHttpInstrumentationConfig = {}) {
    const { allowedHeaders, ...httpConfig } = config;
    const allowed = resolveAllowedHeaders(allowedHeaders);
    super({
      requireParentforOutgoingSpans: false,
      redactedQueryParams: [...DEFAULT_REDACTED_QUERY_PARAMS],
      redactedQueryParamsServer: [...DEFAULT_REDACTED_QUERY_PARAMS],
      ...httpConfig,
      headersToSpanAttributes: httpConfig.headersToSpanAttributes ?? {
        client: { requestHeaders: allowed, responseHeaders: allowed },
        server: { requestHeaders: allowed, responseHeaders: allowed },
      },
    });
  }
}
