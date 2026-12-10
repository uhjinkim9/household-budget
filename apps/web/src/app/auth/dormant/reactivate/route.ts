import { NextRequest, NextResponse } from "next/server";
import { API_BASE } from "@/lib/http";

export function GET(request: NextRequest) {
  const target = new URL(
    `${API_BASE}/auth/dormant/reactivate`,
    request.nextUrl.origin,
  );
  target.searchParams.set("returnTo", request.nextUrl.searchParams.get("returnTo") ?? "/profile");
  return NextResponse.redirect(target);
}
