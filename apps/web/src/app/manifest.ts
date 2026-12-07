import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "공유 가계부",
    short_name: "공유 가계부",
    description: "우리 가계의 흐름을 한눈에",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f4f6f2",
    theme_color: "#173d2d",
    icons: [192, 512].map((size) => ({
      src: `/pwa-icon/${size}?v=calculator`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
