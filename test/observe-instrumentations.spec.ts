import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_HEADERS,
  DEFAULT_REDACTED_QUERY_PARAMS,
  ObserveHttpInstrumentation,
  ObserveNestInstrumentation,
} from '../src';

describe('ObserveHttpInstrumentation', () => {
  it('wraps the official HttpInstrumentation with the SDK safe defaults', () => {
    const instrumentation = new ObserveHttpInstrumentation({ enabled: false });
    try {
      expect(instrumentation).toBeInstanceOf(HttpInstrumentation);
      const config = instrumentation.getConfig();
      expect(config.requireParentforOutgoingSpans).toBe(false);
      expect(config.headersToSpanAttributes).toEqual({
        client: {
          requestHeaders: [...DEFAULT_ALLOWED_HEADERS],
          responseHeaders: [...DEFAULT_ALLOWED_HEADERS],
        },
        server: {
          requestHeaders: [...DEFAULT_ALLOWED_HEADERS],
          responseHeaders: [...DEFAULT_ALLOWED_HEADERS],
        },
      });
      expect(config.redactedQueryParams).toEqual([...DEFAULT_REDACTED_QUERY_PARAMS]);
      expect(config.redactedQueryParamsServer).toEqual([...DEFAULT_REDACTED_QUERY_PARAMS]);
    } finally {
      instrumentation.disable();
    }
  });

  it('merges allowedHeaders with the defaults, normalizes them, and drops sensitive headers', () => {
    const instrumentation = new ObserveHttpInstrumentation({
      enabled: false,
      allowedHeaders: ['X-Correlation-Id', 'Authorization', 'Cookie', 'x-api-key', '  '],
    });
    try {
      const config = instrumentation.getConfig();
      const expected = [...DEFAULT_ALLOWED_HEADERS, 'x-correlation-id'];
      expect(config.headersToSpanAttributes?.server?.requestHeaders).toEqual(expected);
      expect(config.headersToSpanAttributes?.server?.responseHeaders).toEqual(expected);
      expect(config.headersToSpanAttributes?.client?.requestHeaders).toEqual(expected);
      expect(config.headersToSpanAttributes?.client?.responseHeaders).toEqual(expected);
    } finally {
      instrumentation.disable();
    }
  });

  it('honors explicit upstream HttpInstrumentationConfig overrides', () => {
    const headersToSpanAttributes = { server: { requestHeaders: ['x-custom'] } };
    const instrumentation = new ObserveHttpInstrumentation({
      enabled: false,
      redactedQueryParams: ['custom_secret'],
      headersToSpanAttributes,
    });
    try {
      const config = instrumentation.getConfig();
      expect(config.headersToSpanAttributes).toBe(headersToSpanAttributes);
      expect(config.redactedQueryParams).toEqual(['custom_secret']);
      expect(config.redactedQueryParamsServer).toEqual([...DEFAULT_REDACTED_QUERY_PARAMS]);
    } finally {
      instrumentation.disable();
    }
  });
});

describe('ObserveNestInstrumentation', () => {
  it('is the official NestInstrumentation and declares NestJS 12 support', () => {
    const instrumentation = new ObserveNestInstrumentation({ enabled: false });
    try {
      expect(instrumentation).toBeInstanceOf(NestInstrumentation);
      const [definition] = instrumentation.getModuleDefinitions();
      expect(definition?.name).toBe('@nestjs/core');
      expect(definition?.supportedVersions).toEqual(expect.arrayContaining(['>=4.0.0 <12', '>=12.0.1 <13']));
      const files = definition?.files.map((file) => file.name) ?? [];
      expect(files).toEqual(expect.arrayContaining([
        '@nestjs/core/nest-factory.js',
        '@nestjs/core/router/router-execution-context.js',
      ]));
      // No SDK-specific injector hook: spans come from the official implementation only.
      expect(files).not.toContain('@nestjs/core/injector/injector.js');
    } finally {
      instrumentation.disable();
    }
  });
});
