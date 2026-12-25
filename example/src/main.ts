import "./observability";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { telemetry } from "./observability";
import { SERVICE_DESCRIPTION, SERVICE_NAME, SERVICE_VERSION } from "./pkg";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  const swaggerConfig = new DocumentBuilder()
    .setTitle(`${SERVICE_NAME} API`)
    .setDescription(SERVICE_DESCRIPTION)
    .setVersion(SERVICE_VERSION)
    .addBearerAuth()
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup("docs", app, swaggerDocument);

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  Logger.log(
    `Example application is listening on http://localhost:${port}`,
    "Bootstrap",
  );

  // Flush and stop the telemetry pipeline when the application shuts down.
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    Logger.log(`Received ${signal}, shutting down`, "Bootstrap");
    await app.close();
    await telemetry.shutdown();
  };
  process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
  process.once("SIGINT", () => { void shutdown("SIGINT"); });
}

void bootstrap();
