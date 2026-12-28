import { RequestMethod, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";
import { resolveWebUrl } from "./config/public-url.util";

const RATE_LIMIT_WINDOW_MS = 60_000;
const AUTH_RATE_LIMIT = 30;
const API_RATE_LIMIT = 180;
const RATE_LIMIT_EXCLUDED_PATHS = ["/api/health", "/api/metrics"];

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

function rateLimitPath(url: string): string {
  const path = url.split("?")[0].split("#")[0];
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function createRateLimiter() {
  const buckets = new Map<string, RateLimitEntry>();
  const pruneExpired = () => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  };
  const timer = setInterval(pruneExpired, RATE_LIMIT_WINDOW_MS);
  timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const path = rateLimitPath(req.originalUrl ?? req.url ?? "");
    if (
      !path.startsWith("/api/") ||
      RATE_LIMIT_EXCLUDED_PATHS.includes(path)
    ) {
      next();
      return;
    }
    const isAuth = path === "/api/auth" || path.startsWith("/api/auth/");
    const limit = isAuth ? AUTH_RATE_LIMIT : API_RATE_LIMIT;
    const ip = req.ip ?? req.socket?.remoteAddress ?? "unknown";
    const key = `${isAuth ? "auth" : "api"}:${ip}`;
    const now = Date.now();

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      if (buckets.size > 10_000) pruneExpired();
      entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
      buckets.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.resetAt - now) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        statusCode: 429,
        message: "요청이 너무 많아요. 잠시 후 다시 시도해주세요.",
      });
      return;
    }
    next();
  };
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    next();
  });
  app.use(createRateLimiter());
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
    origin: resolveWebUrl(),
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  if (process.env.NODE_ENV !== "production") {
    const config = new DocumentBuilder()
      .setTitle("Mercury Lab Household Budget API")
      .setVersion("1.0")
      .addBearerAuth()
      .build();
    SwaggerModule.setup("docs", app, SwaggerModule.createDocument(app, config));
  }
  await app.listen(process.env.API_PORT ?? 4000);
}
bootstrap();
