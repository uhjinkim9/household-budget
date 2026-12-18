import {
    MiddlewareConsumer,
    Module,
    NestModule,
    RequestMethod,
} from "@nestjs/common";
import { MetricsController } from "./metrics.controller";
import { MetricsMiddleware } from "./metrics.middleware";

@Module({
    controllers: [MetricsController],
    providers: [MetricsMiddleware],
})
export class MetricsModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(MetricsMiddleware).forRoutes({
            path: "{*path}",
            method: RequestMethod.ALL,
        });
    }
}
