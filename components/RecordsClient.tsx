"use client";

import { useEffect, useState } from "react";
import type { SaleRecord } from "@/lib/store";
import type { ProductSalesSummary } from "@/app/api/sales/route";
import { formatTimeKST, formatWon } from "@/lib/format";

interface RecordsClientProps {
  initialSales: SaleRecord[];
  initialTodayTotalAmount: number;
  initialTodayProductSummary: ProductSalesSummary[];
}

export default function RecordsClient({
  initialSales,
  initialTodayTotalAmount,
  initialTodayProductSummary,
}: RecordsClientProps) {
  const [sales, setSales] = useState<SaleRecord[]>(initialSales);
  const [todayTotalAmount, setTodayTotalAmount] = useState(
    initialTodayTotalAmount
  );
  const [productSummary, setProductSummary] = useState<ProductSalesSummary[]>(
    initialTodayProductSummary
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/sales", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          setSales(data.sales ?? []);
          setTodayTotalAmount(data.todayTotalAmount ?? 0);
          setProductSummary(data.todayProductSummary ?? []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleRefresh() {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const response = await fetch("/api/sales", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      setSales(data.sales ?? []);
      setTodayTotalAmount(data.todayTotalAmount ?? 0);
      setProductSummary(data.todayProductSummary ?? []);
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-[family-name:var(--font-display)] text-2xl text-[#5C3A21]">
          판매 기록
        </h1>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="rounded-xl border border-[#EAD7C3] bg-white px-3.5 py-2 text-xs font-bold text-[#5C3A21] hover:bg-[#FDF2E4] disabled:opacity-60 transition-colors"
        >
          {isRefreshing ? "불러오는 중..." : "🔄 새로고침"}
        </button>
      </div>

      {/* 상단 요약: 오늘 총 매출 & 상품별 판매 개수 */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="md:col-span-5 rounded-3xl border border-[#EAD7C3] bg-white p-5 shadow-xs flex flex-col justify-between">
          <p className="text-sm font-semibold text-[#795548]">오늘 총 매출</p>
          <p className="mt-2 font-[family-name:var(--font-display)] text-3xl sm:text-4xl text-[#D97706]">
            {formatWon(todayTotalAmount)}
          </p>
          <p className="mt-2 text-xs text-[#8D6E63]">
            전체 기록 {sales.length}건
          </p>
        </div>

        <div className="md:col-span-7 rounded-3xl border border-[#EAD7C3] bg-white p-5 shadow-xs">
          <p className="text-sm font-semibold text-[#795548] mb-3">
            오늘 상품별 판매 개수
          </p>
          {productSummary.length === 0 ? (
            <p className="text-sm text-[#8D6E63] py-3">
              오늘 판매된 쿠키가 아직 없습니다.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {productSummary.map((item) => (
                <div
                  key={item.productId}
                  className="inline-flex items-center gap-2 rounded-2xl border border-[#F3E5D8] bg-[#FDF2E4]/70 px-3.5 py-2 text-sm"
                >
                  <span aria-hidden="true">{item.emoji}</span>
                  <span className="font-semibold text-[#3E2723]">
                    {item.name}
                  </span>
                  <span className="rounded-full bg-[#D97706] px-2 py-0.5 text-xs font-bold text-white">
                    {item.quantity}개
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 하단: 시간 · 상품 · 수량 · 금액 목록 (최신이 위) */}
      <section className="rounded-3xl border border-[#EAD7C3] bg-white shadow-xs overflow-hidden">
        <div className="border-b border-[#F3E5D8] px-5 py-3.5 flex items-center justify-between">
          <h2 className="font-bold text-base text-[#5C3A21]">
            상세 판매 내역 (최신순)
          </h2>
        </div>

        {sales.length === 0 ? (
          <div className="p-12 text-center text-[#8D6E63]">
            <p className="text-3xl mb-2">🧾</p>
            <p className="text-sm">아직 판매 기록이 없습니다.</p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F3E5D8]">
            {sales.map((sale) => {
              const totalQty = sale.items.reduce(
                (sum, item) => sum + item.quantity,
                0
              );
              return (
                <li
                  key={sale.id}
                  className="px-5 py-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between hover:bg-[#FFFDF9]"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-[#8D6E63]">
                      <span className="font-semibold text-[#795548]">
                        {formatTimeKST(sale.createdAt)}
                      </span>
                      <span>·</span>
                      <span>총 {totalQty}개</span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-semibold text-[#3E2723]">
                      {sale.items.map((item) => (
                        <span key={`${sale.id}-${item.productId}`}>
                          {item.emoji} {item.name} × {item.quantity}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="shrink-0 sm:text-right">
                    <p className="text-lg font-extrabold text-[#5C3A21]">
                      {formatWon(sale.totalAmount)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
