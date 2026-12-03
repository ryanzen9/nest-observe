import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MeterProvider, TracerProvider } from '@opentelemetry/api';
import type { LoggerProvider } from '@opentelemetry/api-logs';
import { InstrumentationBase } from '@opentelemetry/instrumentation';
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs';
import { AggregationTemporality, InMemoryMetricExporter, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { afterEach, describe, expect, it } from 'vitest';
import { OBSERVE_HANDLE, ObserveModule } from '../src/nest/observe.module';
import { observe, type ObserveRuntime } from '../src/sdk';

// enabled: false keeps the constructor from patching immediately.
// registerInstrumentations() calls enable() for that configuration.
class FakeInstrumentation extends InstrumentationBase {
  enableCount = 0;
  disableCount = 0;
  tracerProvider: TracerProvider | undefined;
  meterProvider: MeterProvider | undefined;
  loggerProvider: LoggerProvider | undefined;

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

  override setTracerProvider(tracerProvider: TracerProvider): void {
    this.tracerProvider = tracerProvider;
    super.setTracerProvider(tracerProvider);
  }

  override setMeterProvider(meterProvider: MeterProvider): void {
    this.meterProvider = meterProvider;
    super.setMeterProvider(meterProvider);
  }

  override setLoggerProvider(loggerProvider: LoggerProvider): void {
    this.loggerProvider = loggerProvider;
    super.setLoggerProvider(loggerProvider);
  }
}

let runtime: ObserveRuntime | undefined;

afterEach(async () => {
  await runtime?.shutdown();
  runtime = undefined;
});

describe('custom instrumentations', () => {
  it('registers instrumentations from observe(), passes providers, and disables them on shutdown', async () => {
    const instrumentation = new FakeInstrumentation('pg');
    const metricReader = new PeriodicExportingMetricReader({
      exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
      exportIntervalMillis: 60_000,
    });
    runtime = observe({
      diagnosticLogging: false,
      sampling: 1,
      exporters: {
        span: new InMemorySpanExporter(),
        log: new InMemoryLogRecordExporter(),
        metricReader,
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
    runtime.addInstrumentations([instrumentation]);
    runtime = undefined;
    expect(instrumentation.disableCount).toBe(1);
    expect(instrumentation.enableCount).toBe(1);
  });

  it('registers user instrumentations when built-in HTTP and Nest instrumentations are skipped', async () => {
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
    expect(instrumentation.enableCount).toBe(1);

    await runtime.shutdown();
    runtime = undefined;
    expect(instrumentation.disableCount).toBe(1);
  });

  it('appends instrumentations to an already running runtime without replacing its config', async () => {
    const first = new FakeInstrumentation('first');
    runtime = observe({
      serviceName: 'from-register',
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
      instrumentations: [first, second, second],
    });
    const third = new FakeInstrumentation('third');
    runtime.addInstrumentations([second, third]);

    expect(again).toBe(runtime);
    expect(runtime.config.serviceName).toBe('from-register');
    expect(runtime.config.enabled).toBe(true);
    expect(runtime.config.instrumentations).toEqual([first]);
    expect(first.enableCount).toBe(1);
    expect(second.enableCount).toBe(1);
    expect(third.enableCount).toBe(1);

    await runtime.shutdown();
    runtime = undefined;
    expect(first.disableCount).toBe(1);
    expect(second.disableCount).toBe(1);
    expect(third.disableCount).toBe(1);
  });

  it('does not register instrumentations on an inactive handle', () => {
    const instrumentation = new FakeInstrumentation('pg');
    const extra = new FakeInstrumentation('redis');
    runtime = observe({
      enabled: false,
      diagnosticLogging: false,
      instrumentations: [instrumentation],
    });

    runtime.addInstrumentations([instrumentation, extra]);

    expect(runtime.started).toBe(false);
    expect(runtime.config.instrumentations).toEqual([instrumentation]);
    expect(instrumentation.enableCount).toBe(0);
    expect(extra.enableCount).toBe(0);
  });

  it('registers instrumentations from ObserveModule.forRoot() and disables them when the app shuts down', async () => {
    const instrumentation = new FakeInstrumentation('pg');
    @Module({
      imports: [ObserveModule.forRoot({
        traces: false,
        metrics: false,
        logs: false,
        diagnosticLogging: false,
        instrumentations: [instrumentation],
      })],
    })
    class AppModule {}

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    runtime = moduleRef.get<ObserveRuntime>(OBSERVE_HANDLE);
    await moduleRef.init();

    expect(runtime.started).toBe(true);
    expect(instrumentation.enableCount).toBe(1);

    await moduleRef.close();
    expect(instrumentation.disableCount).toBe(1);
  });

  it('adds ObserveModule.forRoot() instrumentations to the runtime started by observe()', async () => {
    const metricReader = new PeriodicExportingMetricReader({
      exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
      exportIntervalMillis: 60_000,
    });
    runtime = observe({
      serviceName: 'from-register',
      logs: false,
      diagnosticLogging: false,
      sampling: 1,
      exporters: { span: new InMemorySpanExporter(), metricReader },
    });
    const instrumentation = new FakeInstrumentation('ioredis');
    @Module({
      imports: [ObserveModule.forRoot({
        serviceName: 'from-for-root',
        instrumentations: [instrumentation],
      })],
    })
    class AppModule {}

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    const handle = moduleRef.get<ObserveRuntime>(OBSERVE_HANDLE);

    expect(handle).toBe(runtime);
    expect(handle.config.serviceName).toBe('from-register');
    expect(runtime.tracerProvider).toBeDefined();
    expect(runtime.meterProvider).toBeDefined();
    expect(instrumentation.enableCount).toBe(1);
    expect(instrumentation.tracerProvider).toBe(runtime.tracerProvider);
    expect(instrumentation.meterProvider).toBe(runtime.meterProvider);

    await moduleRef.close();
    expect(instrumentation.disableCount).toBe(1);
  });
});
