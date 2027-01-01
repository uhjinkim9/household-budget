import { RequestMethod, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { json, urlencoded } from "express";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";
import {
  isAdminNoticeBodyRequest,
  isWorkspaceImportRequest,
  NOTICE_ADMIN_BODY_LIMIT_BYTES,
  RATE_LIMIT_EXCLUDED_PATHS,
  rateLimitPolicy,
  rateLimitPath,
  WORKSPACE_IMPORT_BODY_LIMIT_BYTES,
  type RateLimitBucket,
} from "./common/request-guards";
import { resolveWebUrl } from "./config/public-url.util";

const RATE_LIMIT_WINDOW_MS = 60_000;

interface RateLimitEntry {
  count: number;
  resetAt: number;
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
    const policy = rateLimitPolicy(req.method, req.originalUrl ?? req.url);
    if (!policy) {
      next();
      return;
    }
    const ip = req.ip ?? req.socket?.remoteAddress ?? "unknown";
    const key: `${RateLimitBucket}:${string}` = `${policy.bucket}:${ip}`;
    const now = Date.now();

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      if (buckets.size > 10_000) pruneExpired();
      entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
      buckets.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > policy.limit) {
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
  // 본문 파서는 아래에서 직접 등록한다. 가져오기 라우트에만 큰 본문 한도를
  // 주고 나머지 JSON 요청은 Nest 기본 한도(100kb)를 그대로 두기 위해서다.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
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
  const importJsonParser = json({ limit: WORKSPACE_IMPORT_BODY_LIMIT_BYTES });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isWorkspaceImportRequest(req.method, req.originalUrl ?? req.url)) {
      next();
      return;
    }
    importJsonParser(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      const status = (error as { status?: number }).status;
      if (status === 413) {
        res.status(413).json({
          statusCode: 413,
          message: "파일이 너무 커요. 10MB 이하의 JSON 파일을 선택해 주세요.",
        });
        return;
      }
      if (status === 400) {
        res.status(400).json({
          statusCode: 400,
          message:
            "JSON 파일을 읽을 수 없어요. 씀씀이표에서 내보낸 JSON 파일인지 확인해 주세요.",
        });
        return;
      }
      next(error);
    });
  });
  // 어드민 팝업 공지 저장은 썸네일 data URL(최대 700,000자)을 담으므로 2MB까지 받는다.
  const noticeJsonParser = json({ limit: NOTICE_ADMIN_BODY_LIMIT_BYTES });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isAdminNoticeBodyRequest(req.method, req.originalUrl ?? req.url)) {
      next();
      return;
    }
    noticeJsonParser(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      const status = (error as { status?: number }).status;
      if (status === 413) {
        res.status(413).json({
          statusCode: 413,
          message: "요청 본문이 너무 커요. 썸네일은 500KB 이하 이미지를 올려 주세요.",
        });
        return;
      }
      if (status === 400) {
        res.status(400).json({
          statusCode: 400,
          message: "요청 본문을 읽을 수 없어요. JSON 형식을 확인해 주세요.",
        });
        return;
      }
      next(error);
    });
  });
  app.use(json());
  app.use(urlencoded({ extended: true }));
  app.setGlobalPrefix("api", {
    exclude: [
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
