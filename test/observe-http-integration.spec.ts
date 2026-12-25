import { register } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SpanKind } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it } from 'vitest';
import { ObserveHttpInstrumentation } from '../src/instrumentation';
import { observe, type ObserveRuntime } from '../src/sdk';

// Node builtins loaded through the ESM loader (as in NestJS 12 apps) are only
// intercepted after the OpenTelemetry ESM loader hook is registered.
register(
  '@opentelemetry/instrumentation/hook.mjs',
  pathToFileURL(join(process.cwd(), 'test', 'entry.mjs')).href,
);

type HttpModule = typeof import('node:http');
type AddressInfo = import('node:net').AddressInfo;

let runtime: ObserveRuntime | undefined;
let server: import('node:http').Server | undefined;

afterEach(async () => {
  await runtime?.shutdown();
  runtime = undefined;
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
});

describe('observe() with ObserveHttpInstrumentation', () => {
  it('emits official HTTP spans with SDK header/query defaults and official HTTP metrics', async () => {
    const spans = new InMemorySpanExporter();
    const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const metricReader = new PeriodicExportingMetricReader({
      exporter: metricExporter,
      exportIntervalMillis: 60_000,
    });

    runtime = observe({
      serviceName: 'http-integration',
      logs: false,
      sampling: 1,
      diagnosticLogging: false,
      exporters: { span: spans, metricReader },
      instrumentations: [new ObserveHttpInstrumentation({ allowedHeaders: ['x-request-id'] })],
    });

    const http: HttpModule = await import('node:http');
    server = http.createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('ok');
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    await new Promise<void>((resolve, reject) => {
      const request = http.get(
        `http://127.0.0.1:${port}/orders/42?token=super-secret&page=2`,
        {
          headers: {
            'x-request-id': 'req-123',
            authorization: 'Bearer top-secret',
            cookie: 'session=secret-cookie',
          },
        },
        (response) => {
          response.resume();
          response.on('end', resolve);
        },
      );
      request.on('error', reject);
    });

    await runtime.forceFlush();
    await new Promise((resolve) => setTimeout(resolve, 25));

    const serverSpan = spans.getFinishedSpans().find((span) => (
      span.kind === SpanKind.SERVER && span.attributes['http.request.method'] === 'GET'
    ));
    expect(serverSpan).toBeDefined();
    expect(serverSpan?.attributes['http.request.header.x-request-id']).toEqual(['req-123']);
    expect(serverSpan?.attributes['http.request.header.authorization']).toBeUndefined();
    expect(serverSpan?.attributes['http.request.header.cookie']).toBeUndefined();
    expect(String(serverSpan?.attributes['url.query'])).toContain('token=[REDACTED]');
    expect(String(serverSpan?.attributes['url.query'])).not.toContain('super-secret');

    const metricNames = metricExporter.getMetrics().flatMap((item) => (
      item.scopeMetrics.flatMap((scope) => scope.metrics.map((metric) => metric.descriptor.name))
    ));
    expect(metricNames).toContain('http.server.request.duration');
  });
});
