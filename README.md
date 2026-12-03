![header](https://capsule-render.vercel.app/api?type=waving&color=gradient&height=220&section=header&text=nest-observe&fontSize=48&fontColor=ffffff&animation=fadeIn)

面向 NestJS 的零配置、Vendor Neutral Observability SDK。基于 OpenTelemetry，通过标准 OTLP 同时发送 Traces、Metrics 和 Logs，可连接 OpenObserve、Grafana、Jaeger、Datadog、Elastic 等兼容后端。

## 快速开始

```bash
pnpm add @ryanzeng/nest-observe
```

把注册入口放在应用入口的第一条 import（必须早于 `@nestjs/core` 和业务模块）：

```ts
import '@ryanzeng/nest-observe/register';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

设置标准 OpenTelemetry 环境变量：

```env
OTEL_SERVICE_NAME=mall-app
OTEL_SERVICE_VERSION=1.0.0
OTEL_EXPORTER_OTLP_ENDPOINT=https://observe.example.com
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20xxx
OTEL_RESOURCE_ATTRIBUTES=git.commit.sha=abc123
OBSERVE_ENVIRONMENT=production
```

通用 endpoint 会自动派生 `/v1/traces`、`/v1/metrics` 和 `/v1/logs`。也可使用标准的 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`、`OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`、`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` 分别覆盖。

初始化或 exporter 配置失败时，SDK 默认保持 fail-open，不会阻止业务应用启动；同时会把脱敏、限频后的诊断信息写入 `stderr`，避免观测链路静默失效。

## OpenObserve 完整示例

仓库内的 [`example`](./example) 是一个可直接运行的 NestJS 应用，包含本地 OpenObserve Docker Compose、环境变量模板、成功/异常接口和 E2E 测试。完整步骤见 [`example/README.md`](./example/README.md)。

## Nest Module

`register` 已能在加载阶段自动挂载 HTTP、Nest Controller、Provider 和 Logger instrumentation。也可以导入全局 Module；它为较晚初始化或测试场景提供 Discovery fallback，并在 Nest 关闭时 flush/shutdown：

```ts
import { Module } from '@nestjs/common';
import { ObserveModule } from '@ryanzeng/nest-observe';

@Module({
  imports: [ObserveModule.forRoot()],
})
export class AppModule {}
```

Module-only 模式还会注册一个全局 Nest interceptor，补采因 HTTP 模块已经加载而无法挂载底层 hook 的已匹配 Controller 请求指标。它与早期 HTTP instrumentation 共享请求状态，不会重复计数。

## 可选 Instrumentation

核心包不内置 pg、ioredis、Redis、Prisma 或其他数据库客户端 instrumentation，这些包也不会成为 `@ryanzeng/nest-observe` 的依赖。应用只安装自己实际使用的适配包，再通过 `instrumentations` 交给 `observe()` 或 `ObserveModule.forRoot()`。类型是 `@opentelemetry/instrumentation` 的 `Instrumentation[]`。

```bash
# node-postgres
pnpm add @opentelemetry/instrumentation-pg

# ioredis
pnpm add @opentelemetry/instrumentation-ioredis

# node-redis
pnpm add @opentelemetry/instrumentation-redis

# Prisma
pnpm add @prisma/instrumentation

# Pino / Winston（日志类，见"自动采集内容 → Logs"）
pnpm add @opentelemetry/instrumentation-pino
pnpm add @opentelemetry/instrumentation-winston
```

`traces` 或 `metrics` 开启时，这些 instrumentation 会和内置的 HTTP、Nest instrumentation 放进同一次 `registerInstrumentations`，并传入当时已经创建的 tracer、meter、logger provider。`shutdown()` 时一并 `disable()`。同一实例重复传入只会注册一次。即使 `traces: false` 且 `metrics: false`（此时会跳过内置 HTTP / Nest instrumentation），传入的 instrumentation 仍会注册。不需要再手动调用 `registerInstrumentations`，也不要创建第二个 `NodeTracerProvider` 或第二套 OTLP exporter。

### 通过 observe({ instrumentations }) 注册

要在 `pg` / `ioredis` 被加载之前完成 patch，请在入口最早处调用 `observe()`，或把下面的文件放在 `@nestjs/core` 和业务模块之前导入：

```ts
// src/observability.ts
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { observe } from '@ryanzeng/nest-observe';

observe({
  instrumentations: [
    new PgInstrumentation(),
    new IORedisInstrumentation(),
  ],
});
```

```ts
// src/main.ts
import './observability';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
```

如果应用使用的是 `redis` 包而不是 `ioredis`，把对应项换成 `@opentelemetry/instrumentation-redis` 的 `RedisInstrumentation`。

### 通过 ObserveModule.forRoot({ instrumentations }) 注册

```ts
import { Module } from '@nestjs/common';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { ObserveModule } from '@ryanzeng/nest-observe';

@Module({
  imports: [
    ObserveModule.forRoot({
      instrumentations: [
        new PgInstrumentation(),
        new IORedisInstrumentation(),
      ],
    }),
  ],
})
export class AppModule {}
```

### 只会 patch 注册之后加载的模块

这些 instrumentation 只会 patch 注册之后才 require / import 的模块。OTel 通过 hook Node 的模块加载器工作：目标模块（如 `pg`、`ioredis`）第一次被加载时，hook 替换它的导出；模块一旦进入 `require.cache`，加载流程不会再走一遍，hook 也不会再触发。ESM 命名空间只读，CJS 下应用已经持有的类引用同样不受事后修改缓存的影响。

因此，要覆盖启动期间就会加载的客户端，请使用 `observe({ instrumentations })`，或一个自定义早入口文件，并在 `@nestjs/core` 与业务模块之前导入。`ObserveModule.forRoot()` 运行在 Nest 模块初始化阶段，客户端往往已经随 AppModule 的依赖图加载过，这时注册可能错过它们。

import 的求值顺序是先处理 imports、再执行模块体：`import { AppModule }` 会把整个依赖图（包括 `PgService` → `pg`）加载完，之后才执行 main.ts 的函数体。Nest 语义层采集（Controller / Provider 方法）不受此限制，那些对象由 DI 在运行时创建。官方对"注册过晚"只给出警告（`_warnOnPreloadedModules`），不会补救，所以放错位置通常不会报错，只是 span 不出现。对于会重排 import 的 bundler，生产环境应使用 Node 的 `--require`（CommonJS）或 `--import`（ESM）预加载编译后的入口文件。

### 单例：后到的 instrumentations 会追加

`observe()` 在进程内只会启动一次。`@ryanzeng/nest-observe/register` 会在 import 时调用无参 `observe()`。之后再次 `observe(options)` 或 `ObserveModule.forRoot(options)` 会返回已经启动的 runtime：`serviceName`、endpoint、`enabled: false` 等配置保持第一次启动的结果，不会被后一次调用覆盖。

后传入的 `instrumentations` 会通过 runtime 的 `addInstrumentations()` 追加到这个正在运行的实例上，按对象实例去重，使用当前的 tracer / meter / logger provider 注册，并在 `shutdown()` 时 `disable()`。因此可以让 `register` 先启动 SDK，再在 `ObserveModule.forRoot({ instrumentations })` 里补上 pg / ioredis。`config.instrumentations` 仍是首次启动时的快照，后追加的实例不会写回该字段。未启动的 handle（`enabled: false`）以及已经 `shutdown()` 的 handle 上调用 `addInstrumentations()` 不会注册任何东西。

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

`@Trace()` 支持同步函数、Promise 和 RxJS Observable，自动记录耗时、异常、ERROR status，并继承当前 context。`@Trace()` 也可应用在 class 上。

## 自动采集内容

Traces：

- Node HTTP client/server、Nest Controller/handler、Provider method
- 应用可通过 `instrumentations` 按需组合 pg、ioredis、Redis、Prisma 等标准 OpenTelemetry instrumentation
- `@Trace()` 自定义 span 和自然 parent/child context
- Controller/Provider 异常事件、错误状态及 stack trace

Logs：

- 默认 Nest `Logger` 的 `verbose/debug/log/warn/error/fatal`
- 遵循 Nest `ConsoleLogger` 的重载解析语义，保留 `error(message, stack?, context?)`、附加消息和结构化参数
- `Error` 或显式 stack 会映射为 OTLP `exception.type`、`exception.message`、`exception.stacktrace` 属性
- 尊重 Nest 11+ 的实例级日志级别过滤（`logLevels` / `setLogLevels` / `Logger.overrideLogger`），上传内容与控制台输出一致
- 对象和数组消息会在脱敏后保持结构化 body；附加的结构化参数会展开为 OTLP attributes，同时保持首个 message 为 body
- OTLP severity、`nestjs.context`、`trace_id`、`span_id`
- `service.name`、`service.version`、`deployment.environment.name`

**采集边界**：自动桥接覆盖所有经过 `ConsoleLogger` 的日志（包括默认 `Logger`）。自定义 `LoggerService` 若完全不经过 `ConsoleLogger`（例如直接封装 Pino/Winston），不会被自动采集。两种接入方式：

一是用 `StructuredLogEmitter` 桥接，在自定义 Logger 里显式 emit：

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

二是注册 OTel 官方的 `@opentelemetry/instrumentation-pino` 或 `@opentelemetry/instrumentation-winston`（方式同上方"可选 Instrumentation"），日志会使用 SDK 注册的全局 Logger Provider，进入同一条 OTLP 管道。

Metrics：

- `system.cpu.utilization`、`process.cpu.time`
- `process.memory.rss`、`nodejs.memory.heap.used`、`nodejs.memory.heap.total`
- `nodejs.eventloop.delay`、`nodejs.eventloop.utilization`
- `nodejs.gc.duration`、`process.uptime`
- `http.server.request.count`、`http.server.request.duration`、`http.server.error.count`
- `nestjs.method.calls`、`nestjs.method.duration`、`nestjs.method.errors`

HTTP 与 Nest method 指标只使用 route template、method、status、controller/provider/method 等有限维度，避免把 URL id 或请求数据变成高基数标签。

OpenObserve 会把 OTel metric 名称中的 `.` 转换为 `_`，例如 `process.uptime` 对应 `process_uptime` stream，`http.server.request.count` 对应 `http_server_request_count`。指标使用独立的 Metrics streams，不在 Logs 的 `default` stream 中；首次数据默认最多需要等待 `metricExportIntervalMillis`（默认 60 秒），也可以调用 `forceFlush()` 立即导出。应用关闭时 SDK 会先采集并 flush runtime observable metrics，再移除 callbacks。

## 程序化配置

```ts
import { observe } from '@ryanzeng/nest-observe';

const telemetry = observe({
  serviceName: 'mall-app',
  serviceVersion: '1.0.0',
  environment: 'production',
  traces: true,
  logs: true,
  metrics: true,
  providerTracing: true,
  controllerTracing: true,
  sampling: 0.1,
  allowedHeaders: ['x-correlation-id'],
});

await telemetry.forceFlush();
await telemetry.shutdown();
```

环境变量方式仍是推荐方式。有合理默认值的配置无需填写。pg、ioredis 等自定义 instrumentation 见上文「可选 Instrumentation」。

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

默认诊断日志直接写入原始 `stderr`，不会经过 Nest Logger，因而不会形成“导出失败日志再次导出”的递归。相同错误在恢复前只报告一次。可以设置 `diagnosticLogging: false` 关闭默认输出，并继续通过 `onError` 接收事件。

同步初始化失败默认返回 `started: false`、`status: 'inactive'` 的 handle。测试或严格部署场景可以设置 `failFast: true`，让同步初始化错误直接阻止 Nest 启动；异步 OTLP 导出错误仍采用 fail-open，并通过 `degraded`、`lastError` 和 `onError` 暴露。

### Sampling

支持显式 `sampling`（0–1）以及标准环境变量：

```env
OTEL_TRACES_SAMPLER=parentbased_traceidratio
OTEL_TRACES_SAMPLER_ARG=0.1
```

也支持 `always_on`、`always_off`、`parentbased_always_on` 和 `parentbased_always_off`。HTTP/runtime/method metrics 不依赖 trace sampling。

## 安全与隐私

- 不采集 request body、完整 Redis value 或数据库参数。
- HTTP header 只按白名单采集；默认仅包含 `accept`、`content-type`、`user-agent`、`x-request-id`、`traceparent`。
- `Authorization`、Cookie、password、secret、token、API key 和手机号字段始终脱敏，即使误加入 header allowlist。
- 常见签名、token、password 等 URL query 参数由 HTTP instrumentation 脱敏。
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

## 开发

项目使用 TDD。完整检查：

```bash
pnpm install
pnpm check
```

最低运行环境为 Node.js 20，支持 NestJS 10、11 和 12。
