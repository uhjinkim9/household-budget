import { Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import {
    isExcludedMetricsPath,
    recordHttpRequest,
    resolveRouteLabel,
} from "./metrics";

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
    use(req: Request, res: Response, next: NextFunction): void {
        if (isExcludedMetricsPath(req.originalUrl ?? req.url ?? "")) {
            next();
            return;
        }
        const startedAt = process.hrtime.bigint();
        res.on("finish", () => {
            const durationSeconds =
                Number(process.hrtime.bigint() - startedAt) / 1e9;
            recordHttpRequest({
                method: req.method,
                route: resolveRouteLabel(req),
                status: res.statusCode,
                durationSeconds,
            });
        });
        next();
    }
}
