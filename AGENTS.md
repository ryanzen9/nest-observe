# Nest Observe

这是一个面向 NestJS 的 OpenTelemetry Observability SDK。基于 OpenTelemetry，通过标准 OTLP 协议发送到 OpenObserve 或其他兼容 OpenTelemetry 的观测平台。

所有插桩必须在调用 `observe({ instrumentations: [...] })` 时显式传入：SDK 不会静默注册任何 instrumentation；内置的 `ObserveHttpInstrumentation` / `ObserveNestInstrumentation` 只是对官方实现的预配置封装，第三方 OTel `Instrumentation` 可直接传入。`ObserveModule.forRoot()` 仅负责应用关闭时的 shutdown，不初始化 SDK。

## 开发规范

**TDD**: 使用 TDD 开发规范，在预先实现功能前，优先推演最终场景以及效果，优先编写测试用例，再进行代码编写。
