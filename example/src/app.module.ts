import { Module } from "@nestjs/common";
import { ObserveModule } from "@ryanzeng/nest-observe";
import { AppController } from "./app.controller";
import { OrdersService } from "./orders.service";

@Module({
  // Lifecycle only: shuts down the runtime initialized by observe() when the app closes.
  imports: [ObserveModule.forRoot()],
  controllers: [AppController],
  providers: [OrdersService],
})
export class AppModule {}
