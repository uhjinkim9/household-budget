import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export function generateStaticParams() {
  return ["180", "192", "512"].map((size) => ({ size }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size } = await params;
  if (!["180", "192", "512"].includes(size)) {
    return new Response(null, { status: 404 });
  }
  const pixels = Number(size);
  return new ImageResponse(
    <svg width={pixels} height={pixels} viewBox="0 0 64 64">
      <rect width="64" height="64" rx="18" fill="#f1bf65" />
      <path d="M16 45V19h7l9 14 9-14h7v26h-7V30l-9 13-9-13v15z" fill="#173d2d" />
    </svg>,
    { width: pixels, height: pixels },
  );
}
