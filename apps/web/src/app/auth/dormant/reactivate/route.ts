import { NextRequest, NextResponse } from "next/server";
import { requireApiBase } from "@/lib/http";

export function GET(request: NextRequest) {
  const target = new URL(
    `${requireApiBase()}/auth/dormant/reactivate`,
    request.nextUrl.origin,
  );
  target.searchParams.set("returnTo", request.nextUrl.searchParams.get("returnTo") ?? "/profile");
  return NextResponse.redirect(target);
}
