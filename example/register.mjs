// NestJS 12 ships ESM packages; OpenTelemetry must register its ESM loader hook
// before the application (and NestJS) is imported.
import { register } from 'node:module';

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
