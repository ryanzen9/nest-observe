import type { Instrumentation } from '@opentelemetry/instrumentation';
import type { LogRecordExporter } from '@opentelemetry/sdk-logs';
import type { MetricReader } from '@opentelemetry/sdk-metrics';
import type { SpanExporter } from '@opentelemetry/sdk-trace-base';

export interface ObserveExporters {
  /** Primarily useful for custom backends and tests. OTLP is used by default. */
  span?: SpanExporter;
  log?: LogRecordExporter;
  metricReader?: MetricReader;
}

export type ObserveSignal = 'sdk' | 'traces' | 'metrics' | 'logs';
export type ObserveErrorStage = 'initialization' | 'export' | 'forceFlush' | 'shutdown';
export type ObserveStatus = 'inactive' | 'starting' | 'active' | 'degraded' | 'stopped';

export interface ObserveErrorEvent {
  signal: ObserveSignal;
  stage: ObserveErrorStage;
  error: Error;
  timestamp: number;
}

export interface ObserveOptions {
  enabled?: boolean;
  serviceName?: string;
  serviceVersion?: string;
  environment?: string;
  instanceId?: string;
  endpoint?: string;
  headers?: Record<string, string>;
  traces?: boolean;
  logs?: boolean;
  metrics?: boolean;
  providerTracing?: boolean;
  controllerTracing?: boolean;
  sampling?: number;
  allowedHeaders?: string[];
  exportTimeoutMillis?: number;
  metricExportIntervalMillis?: number;
  resourceAttributes?: Record<string, string | number | boolean>;
  /** Writes sanitized, rate-limited SDK/export failures to stderr. Defaults to true. */
  diagnosticLogging?: boolean;
  /** Receives sanitized pipeline failure notifications without affecting the application. */
  onError?: (event: ObserveErrorEvent) => void;
  /** Throws synchronous initialization failures instead of degrading to an inactive handle. */
  failFast?: boolean;
  exporters?: ObserveExporters;
  /**
   * Extra OpenTelemetry instrumentations, such as pg, ioredis, or redis.
   * They are registered with the active tracer, meter, and logger providers and disabled on shutdown.
   * Only modules loaded after registration are patched. When a runtime is already active, a later
   * observe() or ObserveModule.forRoot() appends these and leaves the rest of that runtime's config in place.
   */
  instrumentations?: readonly Instrumentation[];
}

export interface ResolvedObserveConfig {
  enabled: boolean;
  serviceName: string;
  serviceVersion: string;
  environment: string;
  instanceId: string;
  endpoints: {
    traces: string | undefined;
    metrics: string | undefined;
    logs: string | undefined;
  };
  headers: Record<string, string>;
  traces: boolean;
  logs: boolean;
  metrics: boolean;
  providerTracing: boolean;
  controllerTracing: boolean;
  sampling: number;
  allowedHeaders: string[];
  exportTimeoutMillis: number;
  metricExportIntervalMillis: number;
  resourceAttributes: Record<string, string | number | boolean>;
  diagnosticLogging: boolean;
  failFast: boolean;
  exporters?: ObserveExporters;
  /** Instrumentations captured from the call that started this runtime. Later additions are not written back. */
  instrumentations?: readonly Instrumentation[];
}

export interface ObserveHandle {
  readonly started: boolean;
  readonly status: ObserveStatus;
  readonly lastError: ObserveErrorEvent | undefined;
  readonly config: Readonly<ResolvedObserveConfig>;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
  /**
   * Registers instrumentations against the active providers.
   * Instances already registered on this handle are ignored.
   * Inactive and stopped handles ignore the call.
   */
  addInstrumentations(instrumentations: readonly Instrumentation[]): void;
}
