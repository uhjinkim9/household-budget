import { timingSafeEqual } from "crypto";
import { Controller, ForbiddenException, Get, Header, Req } from "@nestjs/common";
import type { Request } from "express";
import { metricsRegistry } from "./metrics";

function headerValue(value: string | string[] | undefined): string | undefined {
    const raw = Array.isArray(value) ? value[0] : value;
    return raw?.trim() || undefined;
}

function secureEquals(left: string, right: string): boolean {
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && timingSafeEqual(a, b);
}

export function isPrivateOrLocalIp(value: string): boolean {
    let ip = value.trim().toLowerCase();
    if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
    if (ip.startsWith("::ffff:")) ip = ip.slice(7);
    if (ip === "::1" || ip === "0:0:0:0:0:0:0:1") return true;
    const octets = ip.split(".");
    if (
        octets.length !== 4 ||
        octets.some((part) => !/^\d{1,3}$/.test(part))
    ) {
        return false;
    }
    const first = Number(octets[0]);
    const second = Number(octets[1]);
    if (first === 127) return true;
    if (first === 10) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    if (first === 192 && second === 168) return true;
    return false;
}

function requestIps(req?: Request): string[] {
    if (!req) return [];
    const ips: string[] = [];
    const forwarded = req.headers?.["x-forwarded-for"];
    const rawForwarded = Array.isArray(forwarded)
        ? forwarded.join(",")
        : forwarded;
    if (rawForwarded) {
        ips.push(
            ...rawForwarded
                .split(",")
                .map((value) => value.trim())
                .filter(Boolean),
        );
    }
    const realIp = req.headers?.["x-real-ip"];
    const rawRealIp = Array.isArray(realIp) ? realIp[0] : realIp;
    if (rawRealIp?.trim()) ips.push(rawRealIp.trim());
    if (req.ip) ips.push(req.ip);
    if (req.socket?.remoteAddress) ips.push(req.socket.remoteAddress);
    return ips;
}

function assertMetricsAccess(req?: Request): void {
    const configuredToken = process.env.METRICS_SCRAPE_TOKEN?.trim();
    if (configuredToken) {
        const authorization = headerValue(req?.headers?.["authorization"]);
        const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
        const headerToken = headerValue(req?.headers?.["x-metrics-token"]);
        if (
            (bearer && secureEquals(bearer, configuredToken)) ||
            (headerToken && secureEquals(headerToken, configuredToken))
        ) {
            return;
        }
        throw new ForbiddenException("메트릭 접근 권한이 없어요.");
    }
    if (process.env.NODE_ENV === "production") {
        const ips = requestIps(req);
        if (ips.length === 0 || !ips.every(isPrivateOrLocalIp)) {
            throw new ForbiddenException("메트릭 접근 권한이 없어요.");
        }
    }
}

@Controller("metrics")
export class MetricsController {
    @Get()
    @Header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
    @Header("Cache-Control", "no-store")
    getMetrics(@Req() req: Request): Promise<string> {
        assertMetricsAccess(req);
        return metricsRegistry.metrics();
    }
}
