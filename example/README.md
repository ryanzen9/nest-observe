# NestJS + OpenObserve example

这个应用演示如何通过 `@ryanzeng/nest-observe` 将 NestJS 的 logs、metrics、traces、exceptions 和 runtime metrics 发送到 OpenObserve。

## 本地运行

在仓库根目录安装依赖并构建 SDK：

```bash
pnpm install
pnpm --filter @ryanzeng/nest-observe build
```

启动本地 OpenObserve，并准备应用环境变量：

```bash
docker compose -f example/docker-compose.yml up -d
cp example/.env.example example/.env
pnpm --dir example start:dev
```

开发模式通过 `NODE_OPTIONS='--import ./register.mjs'` 预加载 OpenTelemetry 的 ESM loader hook（NestJS 12 以 ESM 包发布，插桩 `@nestjs/core` 需要它）。生产构建后以如下方式启动：

```bash
pnpm --dir example build
pnpm --dir example start   # node --import ./register.mjs dist/main.js
```

打开 <http://localhost:5080>，使用以下本地演示账号登录：

- 邮箱：`root@example.com`
- 密码：`Complexpass#123`
- 组织：`default`

## 产生观测数据

```bash
curl http://localhost:3000/health

curl -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -d '{"sku":"SKU-001","quantity":2}'

curl http://localhost:3000/orders/demo/failure
```

等待约 10 秒后，可在 OpenObserve 中按 `service.name = nest-observe-example` 查看日志与链路；Metrics 页面可查看 `http.server.request.duration`、`process.*`、`nodejs.*` 等指标。失败接口会返回 500，用于演示异常事件、ERROR span 和错误日志之间的关联。

## 接入方式

初始化只通过 `observe()` 显式完成，配置与要启用的 instrumentation 都在同一个文件里（见 [`src/observability.ts`](./src/observability.ts)）：

```ts
import {
  ObserveHttpInstrumentation,
  ObserveNestInstrumentation,
  observe,
} from '@ryanzeng/nest-observe';
import dotenv from 'dotenv';

dotenv.config();

export const telemetry = observe({
  enabled: true,
  serviceName: 'nest-observe-example',
  serviceVersion: '1.0.0',
  environment: process.env.NODE_ENV || 'local',
  endpoint: process.env.OBSERVE_ENDPOINT || 'http://localhost:5080/api/default',
  headers: {
    Authorization: process.env.OBSERVE_AUTHORIZATION || 'Basic ...',
  },
  traces: true,
  metrics: true,
  logs: true,
  sampling: 1,
  instrumentations: [
    new ObserveHttpInstrumentation({ allowedHeaders: ['x-correlation-id'] }),
    new ObserveNestInstrumentation(),
  ],
});
```

在入口文件的第一条 import 加载它，早于 `@nestjs/core` 和业务模块：

```ts
// src/main.ts
import './observability';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
```

应用关闭时显式调用 `observe()` 返回 handle 的 `shutdown()` 来 flush 并停止 SDK（示例见 [`src/main.ts`](./src/main.ts) 的 `SIGTERM`/`SIGINT` 处理）：

```ts
import { telemetry } from './observability';

const shutdown = async () => {
  await app.close();
  await telemetry.shutdown();
};
```

根模块保持普通的 Nest 模块即可，不需要引入任何 nest-observe 的 Module：

```ts
@Module({
  controllers: [AppController],
  providers: [OrdersService],
})
export class AppModule {}
```

`register.mjs` 用于在 NestJS 12 下注册 OpenTelemetry 的 ESM loader hook：

```js
import { register } from 'node:module';

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
```

`.env` 中的通用 endpoint 必须包含 OpenObserve 组织，但不要包含 `/v1/traces` 等信号路径：

```env
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:5080/api/default
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20<base64(email:password)>
```

连接 OpenObserve Cloud 时，从 **Data Sources > OpenTelemetry** 复制 endpoint 和 token，例如：

```env
OTEL_EXPORTER_OTLP_ENDPOINT=https://api.openobserve.ai/api/<organization>
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20<token>
```

不要提交包含真实凭据的 `.env`；本项目已忽略该文件。

## 验证

```bash
pnpm --dir example check
```
