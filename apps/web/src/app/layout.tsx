import type { Metadata } from "next";
import "../styles/globals.scss";
import "calendar-mercury-lab/styles";
import { Providers } from "./providers";

const environmentPrefix = process.env.NODE_ENV === "production" ? "" : "[DEV] ";

export const metadata: Metadata = {
  title: `${environmentPrefix}Mercury Lab Household Budget Manager`,
  description: "우리 가계의 흐름을 한눈에",
  icons: {
    icon: "/household-budget-mercury-lab.png",
    apple: {
      url: "/pwa-icon/180?v=calculator",
      sizes: "180x180",
      type: "image/png",
    },
  },
  appleWebApp: { capable: true, title: "공유 가계부" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
