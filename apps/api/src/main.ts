import { RequestMethod, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api", {
    exclude: [
      { path: "monitoring/v1/usage", method: RequestMethod.GET },
      { path: "monitoring/v1/accounts", method: RequestMethod.GET },
      { path: "monitoring/v1/access-logs", method: RequestMethod.GET },
      { path: "monitoring/v1/inactive-accounts", method: RequestMethod.GET },
      { path: "monitoring/v1/inactive-accounts/delete", method: RequestMethod.POST },
      { path: "internal/dormancy/run", method: RequestMethod.POST },
    ],
  });
  app.enableCors({
    origin: process.env.WEB_URL ?? "http://localhost:3000",
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  const config = new DocumentBuilder()
    .setTitle("Mercury Lab Household Budget API")
    .setVersion("1.0")
    .addBearerAuth()
    .build();
  SwaggerModule.setup("docs", app, SwaggerModule.createDocument(app, config));
  await app.listen(process.env.API_PORT ?? 4000);
}
bootstrap();
