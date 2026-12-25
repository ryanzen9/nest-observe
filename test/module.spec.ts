import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it } from 'vitest';
import { ObserveModule } from '../src/nest/observe.module';
import { getObserveRuntime, observe, type ObserveRuntime } from '../src/sdk';

let runtime: ObserveRuntime | undefined;

afterEach(async () => {
  await runtime?.shutdown();
  runtime = undefined;
});

describe('ObserveModule', () => {
  it('never initializes the SDK by itself and accepts no options', async () => {
    @Injectable()
    class AppService {
      hello() { return 'hello'; }
    }
    @Module({
      imports: [ObserveModule.forRoot()],
      providers: [AppService],
    })
    class AppModule {}

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();

    expect(getObserveRuntime()).toBeUndefined();
    expect(moduleRef.get(AppService).hello()).toBe('hello');

    await moduleRef.close();
    expect(getObserveRuntime()).toBeUndefined();
    // ObserveModule.forRoot() takes no configuration: initialization always goes through observe().
    expect(ObserveModule.forRoot.length).toBe(0);
  });

  it('shuts down the runtime created by observe() when the Nest application closes', async () => {
    const spans = new InMemorySpanExporter();
    runtime = observe({
      serviceName: 'module-test',
      diagnosticLogging: false,
      sampling: 1,
      metrics: false,
      exporters: { span: spans, log: new InMemoryLogRecordExporter() },
    });
    expect(getObserveRuntime()).toBe(runtime);

    @Module({
      imports: [ObserveModule.forRoot()],
    })
    class AppModule {}

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    expect(runtime.started).toBe(true);

    await moduleRef.close();
    expect(runtime.status).toBe('stopped');
    expect(getObserveRuntime()).toBeUndefined();
    runtime = undefined;
  });
});
