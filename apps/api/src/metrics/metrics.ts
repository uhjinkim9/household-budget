import { Counter, Histogram, Registry } from "@prometheus-io/client";

export const metricsRegistry = new Registry();

export const httpRequestsTotal = new Counter({
    name: "http_requests_total",
    help: "Total HTTP API requests, excluding health checks and metrics scrapes",
    labelNames: ["method", "route", "status"] as const,
    registers: [metricsRegistry],
});

export const httpRequestDurationSeconds = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP API request duration in seconds, excluding health checks and metrics scrapes",
    labelNames: ["method", "route", "status"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [metricsRegistry],
});

// Monitoring pings arrive every minute and must not count as user traffic.
export const EXCLUDED_METRICS_PATHS = ["/api/health", "/api/metrics"];

export function normalizeMetricPath(url: string): string {
    const path = url.split("?")[0].split("#")[0];
    if (path.length > 1) {
        return path.replace(/\/+$/, "");
    }
    return path;
}

export function isExcludedMetricsPath(url: string): boolean {
    return EXCLUDED_METRICS_PATHS.includes(normalizeMetricPath(url));
}

export interface HttpRequestLike {
    method?: string;
    originalUrl?: string;
    url?: string;
    baseUrl?: string;
    route?: { path?: unknown };
}

export function resolveRouteLabel(req: HttpRequestLike): string {
    const routePath = req.route?.path;
    if (typeof routePath === "string" && routePath.length > 0) {
        if (routePath.includes("*")) {
            // The middleware's own catch-all route also matches unknown paths.
            return "unmatched";
        }
        const baseUrl = req.baseUrl ?? "";
        const combined =
            baseUrl.length > 0 && !routePath.startsWith(baseUrl)
                ? `${baseUrl}${routePath}`
                : routePath;
        return normalizeMetricPath(combined);
    }
    const requestPath = normalizeMetricPath(req.originalUrl ?? req.url ?? "");
    if (requestPath === "/docs" || requestPath.startsWith("/docs/")) {
        return "/docs";
    }
    return "unmatched";
}

export interface RecordHttpRequestInput {
    method: string;
    route: string;
    status: number;
    durationSeconds: number;
}

export function recordHttpRequest(input: RecordHttpRequestInput): void {
    const labels = {
        method: input.method,
        route: input.route,
        status: String(input.status),
    };
    httpRequestsTotal.inc(labels);
    httpRequestDurationSeconds.observe(labels, input.durationSeconds);
}
