import "reflect-metadata";
import {
  ObserveHttpInstrumentation,
  ObserveNestInstrumentation,
  observe,
} from "@ryanzeng/nest-observe";
import dotenv from "dotenv";
import { SERVICE_NAME, SERVICE_VERSION } from "./pkg";

dotenv.config();

const ENVIRONMENT = process.env.NODE_ENV || "local";
const ENDPOINT =
  process.env.OBSERVE_ENDPOINT || "http://localhost:5080/api/default";
const AUTHORIZATION =
  process.env.OBSERVE_AUTHORIZATION ||
  "Basic cm9vdEBleGFtcGxlLmNvbTpDb21wbGV4cGFzcyMxMjM=";

// Explicit initialization: every option and every instrumentation is visible here.
// Import this module first in main.ts so instrumentations are enabled before NestJS loads.
export const telemetry = observe({
  enabled: true,
  serviceName: SERVICE_NAME,
  serviceVersion: SERVICE_VERSION,
  environment: ENVIRONMENT,

  endpoint: ENDPOINT,
  headers: {
    Authorization: AUTHORIZATION,
  },

  traces: true,
  metrics: true,
  logs: true,
  sampling: 1,

  exportTimeoutMillis: 10_000,
  metricExportIntervalMillis: 60_000,

  onError(event) {
    console.error(event.signal, event.stage, event.error.message);
  },

  instrumentations: [
    new ObserveHttpInstrumentation({ allowedHeaders: ["x-correlation-id"] }),
    new ObserveNestInstrumentation(),
  ],
});
