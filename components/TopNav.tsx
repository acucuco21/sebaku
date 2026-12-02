"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "판매", emoji: "🧾" },
  { href: "/records", label: "판매 기록", emoji: "📊" },
  { href: "/products", label: "상품 관리", emoji: "🍪" },
] as const;

export default function TopNav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 border-b border-[#EAD7C3] bg-[#FFFDF9]/95 backdrop-blur-sm">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/" className="flex items-center gap-2.5 self-start">
          <span
            className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FDF2E4] border border-[#EAD7C3] text-2xl shadow-xs"
            aria-hidden="true"
          >
            🍪
          </span>
          <div>
            <p className="font-[family-name:var(--font-display)] text-xl leading-tight text-[#5C3A21]">
              세바쿠 계산대
            </p>
            <p className="text-xs text-[#8D6E63]">세상을 바꾸는 쿠키</p>
          </div>
        </Link>

        <nav
          aria-label="주요 메뉴"
          className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#FDF2E4] p-1 border border-[#EAD7C3] sm:flex sm:items-center"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold transition-colors sm:px-4 ${
                  isActive
                    ? "bg-[#D97706] text-white shadow-xs"
                    : "text-[#5C3A21] hover:bg-[#F7E6D4]"
                }`}
              >
                <span aria-hidden="true">{item.emoji}</span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
