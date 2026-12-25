import type { InstrumentationConfig } from '@opentelemetry/instrumentation';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';

export type ObserveNestInstrumentationConfig = InstrumentationConfig;

/**
 * Official OpenTelemetry {@link NestInstrumentation}, re-exported under a stable
 * SDK name so applications can enable NestJS tracing explicitly without adding
 * `@opentelemetry/instrumentation-nestjs-core` to their own dependencies.
 *
 * It is never registered implicitly. Pass it to `observe({ instrumentations: [...] })`.
 */
export class ObserveNestInstrumentation extends NestInstrumentation {
  constructor(config: ObserveNestInstrumentationConfig = {}) {
    super(config);
  }
}
