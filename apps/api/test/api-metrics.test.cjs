const assert = require("node:assert/strict");
const test = require("node:test");
const {
    isExcludedMetricsPath,
    metricsRegistry,
    normalizeMetricPath,
    recordHttpRequest,
    resolveRouteLabel,
} = require("../dist/metrics/metrics.js");

test("normalizes a path without query string or trailing slash", () => {
    assert.equal(normalizeMetricPath("/api/transactions/123?foo=bar"), "/api/transactions/123");
    assert.equal(normalizeMetricPath("/api/metrics/"), "/api/metrics");
    assert.equal(normalizeMetricPath("/"), "/");
});

test("excludes health and metrics scrapes from traffic", () => {
    assert.equal(isExcludedMetricsPath("/api/health"), true);
    assert.equal(isExcludedMetricsPath("/api/health?probe=1"), true);
    assert.equal(isExcludedMetricsPath("/api/metrics"), true);
    assert.equal(isExcludedMetricsPath("/api/metrics/"), true);
    assert.equal(isExcludedMetricsPath("/api/transactions"), false);
    assert.equal(isExcludedMetricsPath("/api/health-report"), false);
});

test("uses the route pattern instead of raw request paths", () => {
    assert.equal(
        resolveRouteLabel({ route: { path: "/api/transactions/:id" }, baseUrl: "" }),
        "/api/transactions/:id",
    );
    assert.equal(
        resolveRouteLabel({ route: { path: "/transactions/:id" }, baseUrl: "/api" }),
        "/api/transactions/:id",
    );
    assert.equal(
        resolveRouteLabel({ route: { path: "/api/{*path}" }, originalUrl: "/api/unknown/abc" }),
        "unmatched",
    );
    assert.equal(resolveRouteLabel({ originalUrl: "/api/unknown/abc" }), "unmatched");
    assert.equal(resolveRouteLabel({ originalUrl: "/docs/index.html" }), "/docs");
});

test("records request count and duration with method, route and status labels", async () => {
    recordHttpRequest({
        method: "GET",
        route: "/api/metrics-test",
        status: 200,
        durationSeconds: 0.25,
    });
    const output = await metricsRegistry.metrics();
    assert.match(
        output,
        /http_requests_total\{method="GET",route="\/api\/metrics-test",status="200"\} 1/,
    );
    assert.match(
        output,
        /http_request_duration_seconds_count\{method="GET",route="\/api\/metrics-test",status="200"\} 1/,
    );
    assert.match(output, /# TYPE http_requests_total counter/);
    assert.match(output, /# TYPE http_request_duration_seconds histogram/);
});
