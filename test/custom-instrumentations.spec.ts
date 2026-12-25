import type { MeterProvider as ApiMeterProvider, TracerProvider as ApiTracerProvider } from '@opentelemetry/api';
import type { LoggerProvider as ApiLoggerProvider } from '@opentelemetry/api-logs';
import { InstrumentationBase } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { observe, type ObserveRuntime } from '../src/sdk';

// enabled: false keeps the constructor from patching immediately.
// registerInstrumentations() calls enable() for that configuration.
class FakeInstrumentation extends InstrumentationBase {
  enableCount = 0;
  disableCount = 0;
  tracerProvider: ApiTracerProvider | undefined;
  meterProvider: ApiMeterProvider | undefined;
  loggerProvider: ApiLoggerProvider | undefined;

  constructor(name = 'fake-instrumentation') {
    super(name, '1.0.0', { enabled: false });
  }

  protected init(): void {}

  override enable(): void {
    this.enableCount += 1;
  }

  override disable(): void {
    this.disableCount += 1;
  }

  override setTracerProvider(tracerProvider: ApiTracerProvider): void {
    this.tracerProvider = tracerProvider;
    super.setTracerProvider(tracerProvider);
  }

  override setMeterProvider(meterProvider: ApiMeterProvider): void {
    this.meterProvider = meterProvider;
    super.setMeterProvider(meterProvider);
  }

  override setLoggerProvider(loggerProvider: ApiLoggerProvider): void {
    this.loggerProvider = loggerProvider;
    super.setLoggerProvider(loggerProvider);
  }
}

function metricReader() {
  return new PeriodicExportingMetricReader({
    exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
    exportIntervalMillis: 60_000,
  });
}

let runtime: ObserveRuntime | undefined;

afterEach(async () => {
  await runtime?.shutdown();
  runtime = undefined;
});

describe('observe() instrumentations', () => {
  it('registers caller-provided instrumentations with the active providers and disables them on shutdown', async () => {
    const instrumentation = new FakeInstrumentation('pg');
    runtime = observe({
      diagnosticLogging: false,
      sampling: 1,
      exporters: {
        span: new InMemorySpanExporter(),
        log: new InMemoryLogRecordExporter(),
        metricReader: metricReader(),
      },
      instrumentations: [instrumentation, instrumentation],
    });

    expect(runtime.started).toBe(true);
    expect(runtime.tracerProvider).toBeDefined();
    expect(runtime.meterProvider).toBeDefined();
    expect(runtime.loggerProvider).toBeDefined();
    expect(runtime.config.instrumentations).toEqual([instrumentation, instrumentation]);
    expect(instrumentation.enableCount).toBe(1);
    expect(instrumentation.tracerProvider).toBe(runtime.tracerProvider);
    expect(instrumentation.meterProvider).toBe(runtime.meterProvider);
    expect(instrumentation.loggerProvider).toBe(runtime.loggerProvider);

    await runtime.shutdown();
    await runtime.shutdown();
    runtime = undefined;
    expect(instrumentation.disableCount).toBe(1);
    expect(instrumentation.enableCount).toBe(1);
  });

  it('does not silently enable HTTP or Nest instrumentations when none are configured', async () => {
    const httpEnable = vi.spyOn(HttpInstrumentation.prototype, 'enable');
    const nestEnable = vi.spyOn(NestInstrumentation.prototype, 'enable');
    runtime = observe({
      diagnosticLogging: false,
      exporters: {
        span: new InMemorySpanExporter(),
        log: new InMemoryLogRecordExporter(),
        metricReader: metricReader(),
      },
    });

    expect(runtime.started).toBe(true);
    expect(runtime.config.instrumentations).toBeUndefined();
    expect(httpEnable).not.toHaveBeenCalled();
    expect(nestEnable).not.toHaveBeenCalled();
  });

  it('registers user instrumentations even when traces, metrics and logs are disabled', async () => {
    const instrumentation = new FakeInstrumentation('ioredis');
    runtime = observe({
      traces: false,
      metrics: false,
      logs: false,
      diagnosticLogging: false,
      instrumentations: [instrumentation],
    });

    expect(runtime.started).toBe(true);
    expect(runtime.tracerProvider).toBeUndefined();
    expect(runtime.meterProvider).toBeUndefined();
    expect(runtime.loggerProvider).toBeUndefined();
    expect(instrumentation.enableCount).toBe(1);

    await runtime.shutdown();
    runtime = undefined;
    expect(instrumentation.disableCount).toBe(1);
  });

  it('returns the running runtime on later observe() calls and ignores later instrumentations', async () => {
    const first = new FakeInstrumentation('first');
    runtime = observe({
      serviceName: 'from-first-call',
      traces: false,
      metrics: false,
      logs: false,
      diagnosticLogging: false,
      instrumentations: [first],
    });
    const second = new FakeInstrumentation('second');
    const again = observe({
      serviceName: 'ignored-later-call',
      enabled: false,
      instrumentations: [first, second],
    });

    expect(again).toBe(runtime);
    expect(runtime.config.serviceName).toBe('from-first-call');
    expect(runtime.config.enabled).toBe(true);
    expect(runtime.config.instrumentations).toEqual([first]);
    expect(first.enableCount).toBe(1);
    expect(second.enableCount).toBe(0);

    await runtime.shutdown();
    runtime = undefined;
    expect(first.disableCount).toBe(1);
    expect(second.disableCount).toBe(0);
  });

  it('does not enable instrumentations when the SDK is disabled', () => {
    const instrumentation = new FakeInstrumentation('pg');
    runtime = observe({
      enabled: false,
      diagnosticLogging: false,
      instrumentations: [instrumentation],
    });

    expect(runtime.started).toBe(false);
    expect(runtime.config.instrumentations).toEqual([instrumentation]);
    expect(instrumentation.enableCount).toBe(0);
  });
});
