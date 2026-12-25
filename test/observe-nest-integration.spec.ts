import 'reflect-metadata';
import { register } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it } from 'vitest';
import { ObserveNestInstrumentation } from '../src/instrumentation';
import { observe, type ObserveRuntime } from '../src/sdk';

// NestJS 12 ships ESM packages; OpenTelemetry must register its ESM loader hook
// before `@nestjs/core` is imported.
register(
  '@opentelemetry/instrumentation/hook.mjs',
  pathToFileURL(join(process.cwd(), 'test', 'entry.mjs')).href,
);

let runtime: ObserveRuntime | undefined;
let app: { close(): Promise<void> } | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  await runtime?.shutdown();
  runtime = undefined;
});

describe('observe() with ObserveNestInstrumentation', () => {
  it('emits the official NestJS instrumentation spans for app creation and controller handlers', async () => {
    const spans = new InMemorySpanExporter();
    runtime = observe({
      serviceName: 'nest-integration',
      logs: false,
      metrics: false,
      sampling: 1,
      diagnosticLogging: false,
      exporters: { span: spans },
      instrumentations: [new ObserveNestInstrumentation()],
    });

    const { Controller, Get, Module } = await import('@nestjs/common');
    const { NestFactory } = await import('@nestjs/core');

    @Controller('orders')
    class OrdersController {
      @Get(':id')
      find() {
        return { id: 'ok' };
      }
    }

    @Module({ controllers: [OrdersController] })
    class AppModule {}

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    app = nestApp;
    await nestApp.listen(0, '127.0.0.1');
    const url = (await nestApp.getUrl()).replace('[::1]', '127.0.0.1');
    const response = await fetch(`${url}/orders/42`);
    expect(response.status).toBe(200);
    await response.text();

    await runtime.forceFlush();

    const finished = spans.getFinishedSpans();
    const names = finished.map((span) => span.name);
    expect(names).toEqual(expect.arrayContaining(['Create Nest App', 'OrdersController.find']));
    const requestSpan = finished.find((span) => span.attributes['nestjs.type'] === 'request_context');
    expect(requestSpan?.name).toBe('OrdersController.find');
    expect(requestSpan?.attributes['http.route']).toBe('/orders/:id');
    expect(requestSpan?.attributes['nestjs.controller']).toBe('OrdersController');
    const handlerSpan = finished.find((span) => span.attributes['nestjs.type'] === 'handler');
    expect(handlerSpan?.name).toBe('find');
    expect(handlerSpan?.attributes['nestjs.callback']).toBe('find');
  });
});
