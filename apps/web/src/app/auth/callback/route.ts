import { NextRequest, NextResponse } from "next/server";
import { requireApiBase } from "@/lib/http";

export function GET(request: NextRequest) {
  const callback = new URL(
    `${requireApiBase()}/auth/oidc/callback`,
    request.nextUrl.origin,
  );
  request.nextUrl.searchParams.forEach((value, key) =>
    callback.searchParams.set(key, value),
  );
  return NextResponse.redirect(callback);
}
