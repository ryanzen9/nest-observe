import {
  DynamicModule,
  Global,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { getObserveRuntime } from '../sdk';

@Injectable()
class ObserveShutdownHook implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    await getObserveRuntime()?.shutdown();
  }
}

/**
 * Optional NestJS lifecycle integration.
 *
 * It never initializes the SDK and accepts no options: call `observe()` explicitly
 * (before Nest modules load) to create providers, exporters and instrumentations.
 * Import this module only when the Nest application should flush and shut down the
 * active runtime automatically when the application closes.
 */
@Global()
@Module({})
export class ObserveModule {
  static forRoot(): DynamicModule {
    return {
      module: ObserveModule,
      global: true,
      providers: [ObserveShutdownHook],
    };
  }
}
