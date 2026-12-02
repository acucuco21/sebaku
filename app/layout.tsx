import type { Metadata } from "next";
import { Jua, Noto_Sans_KR } from "next/font/google";
import TopNav from "@/components/TopNav";
import "./globals.css";

const notoSansKr = Noto_Sans_KR({
  variable: "--font-noto-sans-kr",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

const jua = Jua({
  variable: "--font-jua",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "세바쿠 계산대 | 세상을 바꾸는 쿠키",
  description: "세상을 바꾸는 쿠키 세바쿠 전용 간편 계산대",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${notoSansKr.variable} ${jua.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#FFF8F0] text-[#3E2723]">
        <TopNav />
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-5 sm:px-6 sm:py-6">
          {children}
        </main>
      </body>
    </html>
  );
}
