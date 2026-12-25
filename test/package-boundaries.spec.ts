import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';

describe('public package boundaries', () => {
  it('does not force applications to install a database-specific instrumentation', () => {
    expect(packageJson.dependencies).not.toHaveProperty('@prisma/instrumentation');
    expect(packageJson.dependencies).not.toHaveProperty('@opentelemetry/instrumentation-pg');
    expect(packageJson.dependencies).not.toHaveProperty('@opentelemetry/instrumentation-ioredis');
    expect(packageJson.dependencies).not.toHaveProperty('@opentelemetry/instrumentation-redis');
  });

  it('ships the official HTTP and NestJS instrumentations, upgraded to a NestJS 12 capable release', () => {
    expect(packageJson.dependencies).toHaveProperty('@opentelemetry/instrumentation-http');
    const nestRange = packageJson.dependencies['@opentelemetry/instrumentation-nestjs-core'];
    const minor = Number(nestRange.replace(/^[^0-9]*0\./, '').split('.')[0]);
    expect(minor).toBeGreaterThanOrEqual(74);
  });

  it('exposes no side-effect initialization entrypoint', () => {
    expect(packageJson.sideEffects).toBe(false);
    expect(packageJson.exports).not.toHaveProperty('./register');
    expect(packageJson.exports['.']).toBeDefined();
  });
});
