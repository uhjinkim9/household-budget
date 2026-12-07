import { readFile } from "node:fs/promises";
import { join } from "node:path";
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
  const icon = await readFile(
    join(process.cwd(), "public", "household-budget-mercury-lab.png"),
  );
  return new ImageResponse(
    <img
      src={`data:image/png;base64,${icon.toString("base64")}`}
      width={pixels}
      height={pixels}
      alt=""
    />,
    { width: pixels, height: pixels },
  );
}
