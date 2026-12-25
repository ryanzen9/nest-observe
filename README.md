![header](https://capsule-render.vercel.app/api?type=waving&color=gradient&height=220&section=header&text=nest-observe&fontSize=48&fontColor=ffffff&animation=fadeIn)

面向 NestJS 的 Vendor Neutral Observability SDK。基于 OpenTelemetry，通过标准 OTLP 同时发送 Traces、Metrics 和 Logs，可连接 OpenObserve、Grafana、Jaeger、Datadog、Elastic 等兼容后端。

## 设计原则

- **显式初始化**：调用一次 `observe()` 完成 SDK 生命周期初始化（provider、exporter、日志桥接、运行时指标等）。
- **插桩全部由配置决定**：`observe()` 不会静默注册任何 HTTP / Nest / 第三方 instrumentation。只有传给 `instrumentations` 的实例才会被注册。
- **内置封装 + 第三方直通**：SDK 导出封装好安全默认值的 `ObserveHttpInstrumentation`、`ObserveNestInstrumentation` 供快速配置；同时 `instrumentations` 接受任何符合 OpenTelemetry `Instrumentation` 规范的第三方包实例。
- **配置清晰可见**：没有副作用入口文件（已移除 `@ryanzeng/nest-observe/register`），也没有隐式初始化模块。

## 快速开始

要求 Node.js >= 22.15.0，支持 NestJS 10、11、12（Nest 12 需 >= 12.0.1）。

```bash
pnpm add @ryanzeng/nest-observe
```

创建显式初始化文件，把 SDK 配置和要启用的 instrumentation 都写清楚：

```ts
// src/observability.ts
import {
  ObserveHttpInstrumentation,
  ObserveNestInstrumentation,
  observe,
} from '@ryanzeng/nest-observe';

export const telemetry = observe({
  serviceName: 'mall-app',
  serviceVersion: '1.0.0',
  environment: 'production',
  endpoint: 'https://observe.example.com',
  headers: { Authorization: 'Basic xxx' },

  traces: true,
  metrics: true,
  logs: true,

  instrumentations: [
    new ObserveHttpInstrumentation({ allowedHeaders: ['x-correlation-id'] }),
    new ObserveNestInstrumentation(),
  ],
});
```

在应用入口的**第一条 import** 加载它（必须早于 `@nestjs/core` 和业务模块）：

```ts
// src/main.ts
import './observability';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

### NestJS 12 / ESM 应用的加载器

NestJS 12 以 ESM 包发布，OpenTelemetry 需要先注册 ESM loader hook（即使应用本身是 CommonJS）。创建 `register.mjs`：

```js
import { register } from 'node:module';

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
```

使用 `--import` 预加载后启动（NestJS 10/11 的 CommonJS 应用不需要这一步；使用 ESM 的应用同样需要）：

```bash
node --import ./register.mjs dist/main.js
```

> 预加载文件（对应 `src/observability.ts`）必须在 `@nestjs/core`、`http`、`pg`、`ioredis` 等模块被 import / require 之前执行，否则这些模块不会被打点。`observe()` 必须在首次调用时就拿到全部 `instrumentations`。

## 内置封装的 Instrumentation

两者都是对官方 OpenTelemetry instrumentation 的薄封装，**不会被隐式启用**，需要显式传入 `observe({ instrumentations: [...] })`。

### `ObserveHttpInstrumentation`

封装官方 `@opentelemetry/instrumentation-http` 的 `HttpInstrumentation`，附带 SDK 的安全默认值：

```ts
import { ObserveHttpInstrumentation } from '@ryanzeng/nest-observe';

new ObserveHttpInstrumentation({
  // 追加采集的 header（与默认白名单合并、转小写、自动剔除敏感 header）
  allowedHeaders: ['x-correlation-id'],
});
```

默认行为：

| 配置 | 默认值 |
|---|---|
| `headersToSpanAttributes` | 只采集白名单 header（默认 `accept`、`content-type`、`user-agent`、`x-request-id`、`traceparent`）且过滤 `authorization`、`cookie`、`token`、`password` 等敏感项 |
| `redactedQueryParams` / `redactedQueryParamsServer` | 客户端与服务端 span 都会脱敏：`sig`、`Signature`、`AWSAccessKeyId`、`X-Goog-Signature`、`X-Amz-Signature`、`X-Amz-Credential`、`X-Amz-Security-Token`、`password`、`passwd`、`token`、`access_token`、`api_key`、`secret` |
| `requireParentforOutgoingSpans` | `false`（没有父 span 时也生成 outgoing span） |
| HTTP 指标 | `metrics: true` 时由官方 `HttpInstrumentation` 自动产出 `http.server.request.duration`、`http.client.request.duration` |

构造参数继承官方 `HttpInstrumentationConfig`，你显式传入的 `headersToSpanAttributes`、`redactedQueryParams` 等会覆盖对应默认值。如果不需要 SDK 的默认脱敏/白名单，也可以直接使用官方原始类：

```ts
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';

observe({ instrumentations: [new HttpInstrumentation()] });
```

### `ObserveNestInstrumentation`

封装官方 [`@opentelemetry/instrumentation-nestjs-core`](https://www.npmjs.com/package/@opentelemetry/instrumentation-nestjs-core)（`^0.74.0`）的 `NestInstrumentation`，支持 `@nestjs/core >=4.0.0 <12` 与 `>=12.0.1 <13`，不再包含任何 SDK 自定义的 Nest 补丁。

```ts
import { ObserveNestInstrumentation } from '@ryanzeng/nest-observe';

new ObserveNestInstrumentation();
```

产出的 span（与官方实现一致）：

| Span 名称 | `nestjs.type` | 说明 |
|---|---|---|
| `Create Nest App` | `app_creation` | `NestFactory(Static).create` 启动过程 |
| `<ControllerName>.<method>` | `request_context` | 请求上下文，带 `http.route`、`http.request.method` 等属性 |
| `<method>` | `handler` | Controller handler 的具体执行 |

> 官方 NestJS instrumentation 只 hook `@nestjs/core/nest-factory.js` 与 `router-execution-context.js`，**不采集** Provider 方法级 span，也不产出 `nestjs.method.*` 指标。这正是"统一使用官方实现"后的行为。

## 第三方 Instrumentation

`observe({ instrumentations })` 接受任意 `@opentelemetry/instrumentation` 的 `Instrumentation` 实例，不需要二次封装：

```bash
pnpm add @opentelemetry/instrumentation-pg @opentelemetry/instrumentation-ioredis
```

```ts
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import {
  ObserveHttpInstrumentation,
  ObserveNestInstrumentation,
  observe,
} from '@ryanzeng/nest-observe';

observe({
  instrumentations: [
    new ObserveHttpInstrumentation(),
    new ObserveNestInstrumentation(),
    new PgInstrumentation(),
    new IORedisInstrumentation(),
  ],
});
```

- SDK 只会注册你传入的实例；这些包不会成为 `@ryanzeng/nest-observe` 的依赖，按需自行安装即可。
- 同一实例重复传入会按对象身份去重；`shutdown()` 时会逐一 `disable()` 所有已注册的 instrumentation（由官方 `registerInstrumentations` 统一管理）。
- 它们在注册时拿到 SDK 当前的 tracer / meter / logger provider，因此会进入同一条 OTLP 管道，不要创建第二个 `NodeTracerProvider`。
- 常见的日志类插桩（`@opentelemetry/instrumentation-pino`、`-winston`）同样直接传入即可，见"自动采集内容 → Logs"。

### 只会 patch 注册之后加载的模块

OTel instrumentation 通过 hook Node 模块加载器工作：目标模块第一次被 require / import 时替换它的导出；模块一旦进入缓存，注册就不会再触发。因此请把 `observe({ instrumentations })` 放在最早执行的入口文件（`main.ts` 第一条 import，或用 `--require` / `--import` 预加载），早于 `@nestjs/core` 和业务模块。

## observe() 的注册语义

- `observe()` 是进程单例：**只有第一次调用会初始化 SDK 并注册 instrumentation**，后续调用直接返回正在运行的 runtime，传入的配置与 `instrumentations` 都会被忽略。
- `enabled: false` 或 `OBSERVE_ENABLED=false` 时返回 `started: false` 的 inactive handle，不会注册任何 instrumentation。
- 初始化失败默认 fail-open，返回 inactive handle 并写入脱敏诊断；`failFast: true` 时抛出同步初始化错误。

## 优雅关闭

`observe()` 返回的 handle 提供 `forceFlush()` 与 `shutdown()`；SDK 不包含任何 Nest 模块或隐式生命周期钩子。在应用关闭或收到终止信号时显式关闭，flush 并停止定时器 / 导出器：

```ts
import { telemetry } from './observability';

const app = await NestFactory.create(AppModule);
await app.listen(3000);

const shutdown = async () => {
  await app.close();
  await telemetry.shutdown();
};
process.once('SIGTERM', () => { void shutdown(); });
process.once('SIGINT', () => { void shutdown(); });
```

## 装饰器

```ts
import { Injectable } from '@nestjs/common';
import { IgnoreTrace, Trace } from '@ryanzeng/nest-observe';

@Injectable()
export class OrderService {
  @Trace('order.create')
  async createOrder() {
    return this.reserveInventory();
  }

  @Trace()
  private async reserveInventory() {
    // 自动成为 order.create 的 child span
  }

  @IgnoreTrace()
  healthCheck() {
    return 'ok';
  }
}
```

`@Trace()` 支持同步函数、Promise 和 RxJS Observable，自动记录耗时、异常、ERROR status，并继承当前 context，也可应用在 class 上。`@IgnoreTrace()` 可覆盖 class 级 `@Trace()`。

## 采集内容

### Traces

- 完全由 `observe({ instrumentations })` 中传入的 instrumentation 决定：内置封装的 `ObserveHttpInstrumentation` / `ObserveNestInstrumentation`，以及任意第三方 OTel instrumentation（pg、ioredis、Redis、Prisma 等）。
- `@Trace()` 自定义 span 和自然 parent/child context。
- 所有 span 在导出前经过 `SpanRedactionProcessor` 兜底脱敏（敏感属性名、敏感文本、request body / db 参数类属性）。

### Logs

- 默认 Nest `Logger` 的 `verbose/debug/log/warn/error/fatal` 桥接（`logs: true` 时由 SDK 核心启用）。
- 遵循 Nest `ConsoleLogger` 的重载解析语义，保留 `error(message, stack?, context?)`、附加消息和结构化参数。
- `Error` 或显式 stack 会映射为 OTLP `exception.type`、`exception.message`、`exception.stacktrace` 属性。
- 尊重 Nest 11+ 的实例级日志级别过滤（`logLevels` / `setLogLevels` / `Logger.overrideLogger`），上传内容与控制台输出一致。
- 对象和数组消息会在脱敏后保持结构化 body；附加的结构化参数会展开为 OTLP attributes，同时保持首个 message 为 body。
- OTLP severity、`nestjs.context`、`trace_id`、`span_id`。
- 未捕获异常（`uncaughtExceptionMonitor`）也会被捕获并写入 Logs。

**采集边界**：自动桥接覆盖所有经过 `ConsoleLogger` 的日志（包括默认 `Logger`）。自定义 `LoggerService` 若完全不经过 `ConsoleLogger`（例如直接封装 Pino/Winston），不会被自动采集。两种接入方式：

一是用 `OpenTelemetryLogEmitter` 桥接，在自定义 Logger 里显式 emit：

```ts
import { Injectable, LoggerService } from '@nestjs/common';
import { OpenTelemetryLogEmitter, redact } from '@ryanzeng/nest-observe';

@Injectable()
export class CustomLogger implements LoggerService {
  private readonly emitter = new OpenTelemetryLogEmitter();

  error(message: unknown, context?: string): void {
    // 继续执行你的 Pino/Winston 输出……
    this.emitter.emit({
      body: redact(message),
      severityText: 'ERROR',
      attributes: context ? { 'nestjs.context': context } : {},
      timestamp: Date.now(),
    });
  }
}
```

二是注册 OTel 官方的 `@opentelemetry/instrumentation-pino` 或 `@opentelemetry/instrumentation-winston`（放进 `observe({ instrumentations: [...] })`），日志会使用 SDK 注册的全局 Logger Provider，进入同一条 OTLP 管道。

### Metrics

SDK 核心在 `metrics: true` 时自动采集运行时指标：

- `system.cpu.utilization`、`process.cpu.time`
- `process.memory.rss`、`nodejs.memory.heap.used`、`nodejs.memory.heap.total`
- `nodejs.eventloop.delay`、`nodejs.eventloop.utilization`
- `nodejs.gc.duration`、`process.uptime`

HTTP 指标由官方 instrumentation 产出（启用 `ObserveHttpInstrumentation` 或官方 `HttpInstrumentation` 且 `metrics: true` 时）：

- `http.server.request.duration`、`http.client.request.duration`

> 0.2.0 起移除了 SDK 自研的 `http.server.request.count`、`http.server.error.count` 与 `nestjs.method.*` 指标，统一使用官方实现。

OpenObserve 会把 OTel metric 名称中的 `.` 转换为 `_`，例如 `process.uptime` 对应 `process_uptime` stream，`http.server.request.duration` 对应 `http_server_request_duration`。指标使用独立的 Metrics streams；首次数据默认最多需要等待 `metricExportIntervalMillis`（默认 60 秒），也可以调用 `forceFlush()` 立即导出。应用关闭时 SDK 会先采集并 flush runtime observable metrics，再移除 callbacks。

## 程序化配置

所有选项都可以在 `observe()` 里显式书写（推荐），也可以继续使用标准环境变量：

```ts
import {
  ObserveHttpInstrumentation,
  ObserveNestInstrumentation,
  observe,
} from '@ryanzeng/nest-observe';

const telemetry = observe({
  serviceName: 'mall-app',
  serviceVersion: '1.0.0',
  environment: 'production',
  endpoint: 'https://observe.example.com',
  sampling: 0.1,
  traces: true,
  logs: true,
  metrics: true,
  instrumentations: [
    new ObserveHttpInstrumentation({ allowedHeaders: ['x-correlation-id'] }),
    new ObserveNestInstrumentation(),
  ],
});

await telemetry.forceFlush();
await telemetry.shutdown();
```

支持的标准环境变量包括：

```env
OTEL_SERVICE_NAME=mall-app
OTEL_SERVICE_VERSION=1.0.0
OTEL_EXPORTER_OTLP_ENDPOINT=https://observe.example.com
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20xxx
OTEL_RESOURCE_ATTRIBUTES=git.commit.sha=abc123
OBSERVE_ENVIRONMENT=production
```

通用 endpoint 会自动派生 `/v1/traces`、`/v1/metrics` 和 `/v1/logs`；也可使用 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`、`OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`、`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` 分别覆盖。环境变量只影响 SDK 配置，**不会**替你选择 instrumentation —— 插桩始终显式写在 `instrumentations` 数组里。

### 故障诊断

SDK 会区分本地 pipeline 已启动和远端导出是否健康。`status` 可能为 `inactive`、`starting`、`active`、`degraded` 或 `stopped`；例如 OTLP endpoint 返回 401 时，业务继续运行，但状态会变为 `degraded`：

```ts
const telemetry = observe({
  serviceName: 'mall-app',
  endpoint: 'https://observe.example.com',
  onError(event) {
    // event.error 已脱敏，不包含 Authorization、token 等凭据。
    console.error(event.signal, event.stage, event.error.message);
  },
});

console.log(telemetry.status, telemetry.lastError);
```

默认诊断日志直接写入原始 `stderr`，不会经过 Nest Logger，因而不会形成"导出失败日志再次导出"的递归。相同错误在恢复前只报告一次。可以设置 `diagnosticLogging: false` 关闭默认输出，并继续通过 `onError` 接收事件。

同步初始化失败默认返回 `started: false`、`status: 'inactive'` 的 handle。测试或严格部署场景可以设置 `failFast: true`，让同步初始化错误直接阻止 Nest 启动；异步 OTLP 导出错误仍采用 fail-open，并通过 `degraded`、`lastError` 和 `onError` 暴露。

### Sampling

支持显式 `sampling`（0–1）以及标准环境变量：

```env
OTEL_TRACES_SAMPLER=parentbased_traceidratio
OTEL_TRACES_SAMPLER_ARG=0.1
```

也支持 `always_on`、`always_off`、`parentbased_always_on` 和 `parentbased_always_off`。HTTP/runtime metrics 不依赖 trace sampling。

## 安全与隐私

- `ObserveHttpInstrumentation` 默认只按白名单采集 header（`accept`、`content-type`、`user-agent`、`x-request-id`、`traceparent`），`Authorization`、Cookie、password、secret、token、API key 和手机号等敏感 header 会从白名单中剔除。
- `ObserveHttpInstrumentation` 默认对客户端与服务端 span 的 URL query 参数脱敏（敏感参数值替换为 `REDACTED`）。
- 使用裸 `HttpInstrumentation` 或第三方 instrumentation 时，它们遵循各自的上游默认配置；SDK 仍会在导出前通过 `SpanRedactionProcessor` 对敏感属性名、敏感文本、request body / db 参数类属性做最后一道脱敏。
- 不采集 request body、完整 Redis value 或数据库参数。
- Batch processor 异步发送，带有有限队列、batch size、export timeout 和 metric cardinality limit。

## 资源属性

三类信号统一带有：

```text
service.name
service.version
deployment.environment.name
service.instance.id
telemetry.sdk.name
telemetry.sdk.version
host.name
```

`OTEL_RESOURCE_ATTRIBUTES` 可补充 `git.commit.sha`、`container.id` 等自定义资源信息。

## 从 0.1.x 升级（0.2.0 破坏性变更）

- 移除副作用入口 `@ryanzeng/nest-observe/register`：改为在 `src/observability.ts` 中显式调用 `observe()`，并在 `main.ts` 第一条 import 引入。
- 彻底移除 `ObserveModule`（`forRoot`）：初始化只通过 `observe()`；应用关闭时调用 `observe()` 返回 handle 的 `shutdown()`（或 `getObserveRuntime()?.shutdown()`），不再提供自动的 Nest 生命周期集成。
- 移除 `observe()` 中的 `providerTracing`、`controllerTracing`、`allowedHeaders` 选项：`allowedHeaders` 移入 `ObserveHttpInstrumentation({ allowedHeaders })`；Provider 方法级 span 与 `nestjs.method.*` 指标随自定义 Nest 适配一起移除。
- 不再自动注册 HTTP/Nest instrumentation：显式传入 `new ObserveHttpInstrumentation()` 与 `new ObserveNestInstrumentation()`。
- 移除 `ObserveHandle.addInstrumentations()` 与"后续 `observe()` 追加插桩"：只有第一次 `observe()` 调用会注册 `instrumentations`。
- 移除自研 `HttpRequestMetrics`、`NestHttpMetricsInterceptor`、`NestMethodInstrumenter`、`CompatibleNestInstrumentation` 及对应指标；NestJS 支持改由官方 `@opentelemetry/instrumentation-nestjs-core@^0.74.0` 提供。
- 升级 OpenTelemetry 依赖到 `@opentelemetry/sdk-trace@^3.2.0`、`sdk-metrics@^3.2.0`、`sdk-logs@^3.2.0`、`instrumentation@^0.303.0`、`instrumentation-http@^0.303.0`；最低 Node.js 版本提升到 22.15.0。

## 开发

项目使用 TDD。完整检查：

```bash
pnpm install
pnpm check
```
