"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Product } from "@/lib/store";
import { formatWon } from "@/lib/format";

interface PosClientProps {
  initialProducts: Product[];
}

export default function PosClient({ initialProducts }: PosClientProps) {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [isLoading, setIsLoading] = useState(initialProducts.length === 0);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/products", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && Array.isArray(data.products)) {
          setProducts(data.products);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const cartItems = products
    .filter((product) => (quantities[product.id] ?? 0) > 0)
    .map((product) => ({
      product,
      quantity: quantities[product.id] ?? 0,
    }));

  const totalCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalAmount = cartItems.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0
  );

  function addOne(productId: string) {
    setFeedback(null);
    setQuantities((prev) => ({
      ...prev,
      [productId]: (prev[productId] ?? 0) + 1,
    }));
  }

  function changeQuantity(productId: string, delta: number) {
    setFeedback(null);
    setQuantities((prev) => {
      const next = (prev[productId] ?? 0) + delta;
      if (next <= 0) {
        const rest = { ...prev };
        delete rest[productId];
        return rest;
      }
      return { ...prev, [productId]: next };
    });
  }

  function clearCart() {
    setQuantities({});
    setMobileCartOpen(false);
  }

  async function handleCompleteSale() {
    if (cartItems.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cartItems.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
          })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setFeedback({
          type: "error",
          message: data.error || "판매 처리 중 문제가 발생했습니다.",
        });
        return;
      }

      const soldAmount = totalAmount;
      clearCart();
      setFeedback({
        type: "success",
        message: `${formatWon(soldAmount)} 판매가 완료되었습니다!`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "서버와 통신하지 못했습니다. 다시 시도해 주세요.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="pb-36 lg:pb-6">
      {feedback && (
        <div
          role="status"
          className={`mb-4 rounded-2xl border px-4 py-3 text-sm font-semibold flex items-center justify-between gap-3 ${
            feedback.type === "success"
              ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]"
              : "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]"
          }`}
        >
          <span>
            {feedback.type === "success" ? "✅ " : "⚠️ "}
            {feedback.message}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs opacity-70 hover:opacity-100 px-2 py-1"
          >
            닫기
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* 왼쪽: 상품 카드 목록 */}
        <section className="lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h1 className="font-[family-name:var(--font-display)] text-2xl text-[#5C3A21]">
              오늘의 쿠키
            </h1>
            <span className="text-xs text-[#8D6E63]">
              쿠키를 눌러 장바구니에 담아주세요
            </span>
          </div>

          {isLoading ? (
            <div className="rounded-3xl border border-[#EAD7C3] bg-white p-10 text-center text-[#8D6E63]">
              <p className="text-3xl mb-2">🍪</p>
              <p className="text-sm font-semibold">쿠키 목록을 불러오는 중...</p>
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#DFC7AE] bg-white p-10 text-center">
              <p className="text-4xl mb-3">🍪</p>
              <p className="font-semibold text-[#5C3A21] mb-2">
                등록된 쿠키가 아직 없어요
              </p>
              <Link
                href="/products"
                className="inline-flex items-center justify-center rounded-xl bg-[#D97706] px-4 py-2 text-sm font-bold text-white hover:bg-[#B45309] transition-colors"
              >
                상품 관리에서 쿠키 추가하기
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              {products.map((product) => {
                const count = quantities[product.id] ?? 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => addOne(product.id)}
                    className={`group relative flex flex-col items-center justify-between rounded-3xl border p-4 text-center transition-all active:scale-[0.97] min-h-[156px] shadow-xs ${
                      count > 0
                        ? "border-[#D97706] bg-[#FFFDF8] ring-2 ring-[#D97706]/25"
                        : "border-[#EAD7C3] bg-white hover:border-[#D97706]/60 hover:bg-[#FFFDF9]"
                    }`}
                  >
                    {count > 0 && (
                      <span className="absolute top-3 right-3 inline-flex min-w-7 h-7 items-center justify-center rounded-full bg-[#D97706] px-2 text-xs font-bold text-white shadow-xs">
                        {count}
                      </span>
                    )}

                    <span
                      className="text-5xl leading-none my-2 transition-transform group-hover:scale-110"
                      aria-hidden="true"
                    >
                      {product.emoji}
                    </span>

                    <div className="w-full space-y-1">
                      <p className="font-bold text-[#3E2723] text-sm sm:text-base leading-snug break-keep">
                        {product.name}
                      </p>
                      <p className="text-sm font-extrabold text-[#B45309]">
                        {formatWon(product.price)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 오른쪽 (데스크톱): 계산대 패널 */}
        <aside className="hidden lg:block lg:col-span-5 sticky top-24">
          <div className="rounded-3xl border border-[#EAD7C3] bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-[#F3E5D8] pb-3 mb-4">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-[#5C3A21]">
                계산대
              </h2>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-xs font-semibold text-[#8D6E63] hover:text-[#5C3A21] underline underline-offset-2"
                >
                  비우기
                </button>
              )}
            </div>

            {cartItems.length === 0 ? (
              <div className="py-12 text-center text-[#8D6E63]">
                <p className="text-3xl mb-2">🧺</p>
                <p className="text-sm">왼쪽에서 쿠키를 선택해 주세요.</p>
              </div>
            ) : (
              <ul className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                {cartItems.map(({ product, quantity }) => (
                  <li
                    key={product.id}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[#FDF2E4]/70 px-3.5 py-2.5 border border-[#F3E5D8]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm text-[#3E2723] truncate">
                        {product.emoji} {product.name}
                      </p>
                      <p className="text-xs text-[#795548]">
                        {formatWon(product.price)} × {quantity} ={" "}
                        <span className="font-bold text-[#5C3A21]">
                          {formatWon(product.price * quantity)}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`${product.name} 수량 감소`}
                        onClick={() => changeQuantity(product.id, -1)}
                        className="h-9 w-9 rounded-xl border border-[#EAD7C3] bg-white text-lg font-bold text-[#5C3A21] hover:bg-[#FDF2E4] active:scale-95"
                      >
                        −
                      </button>
                      <span className="w-7 text-center font-bold text-sm text-[#3E2723]">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`${product.name} 수량 증가`}
                        onClick={() => changeQuantity(product.id, 1)}
                        className="h-9 w-9 rounded-xl border border-[#EAD7C3] bg-white text-lg font-bold text-[#5C3A21] hover:bg-[#FDF2E4] active:scale-95"
                      >
                        +
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-5 border-t border-[#F3E5D8] pt-4 space-y-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-[#795548]">
                  합계 ({totalCount}개)
                </span>
                <span className="text-2xl font-extrabold text-[#5C3A21]">
                  {formatWon(totalAmount)}
                </span>
              </div>

              <button
                type="button"
                disabled={cartItems.length === 0 || isSubmitting}
                onClick={handleCompleteSale}
                className="w-full rounded-2xl bg-[#D97706] py-4 text-base font-extrabold text-white shadow-sm transition-colors hover:bg-[#B45309] disabled:cursor-not-allowed disabled:bg-[#E5D5C5] disabled:text-[#9E8B7B]"
              >
                {isSubmitting ? "판매 처리 중..." : "판매 완료"}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* 모바일 하단 고정 계산 바 */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#EAD7C3] bg-white/95 backdrop-blur-sm shadow-[0_-6px_20px_rgba(92,58,33,0.08)] lg:hidden">
        {mobileCartOpen && cartItems.length > 0 && (
          <div className="max-h-64 overflow-y-auto border-b border-[#F3E5D8] bg-[#FFFDF9] px-4 py-3 space-y-2">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-bold text-[#795548]">
                담긴 쿠키 ({totalCount}개)
              </span>
              <button
                type="button"
                onClick={clearCart}
                className="text-xs font-semibold text-[#8D6E63] underline"
              >
                전체 비우기
              </button>
            </div>
            {cartItems.map(({ product, quantity }) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-[#FDF2E4]/70 px-3 py-2 border border-[#F3E5D8]"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#3E2723] truncate">
                    {product.emoji} {product.name}
                  </p>
                  <p className="text-xs text-[#795548]">
                    {formatWon(product.price * quantity)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`${product.name} 수량 감소`}
                    onClick={() => changeQuantity(product.id, -1)}
                    className="h-9 w-9 rounded-xl border border-[#EAD7C3] bg-white text-base font-bold text-[#5C3A21]"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm font-bold">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    aria-label={`${product.name} 수량 증가`}
                    onClick={() => changeQuantity(product.id, 1)}
                    className="h-9 w-9 rounded-xl border border-[#EAD7C3] bg-white text-base font-bold text-[#5C3A21]"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            disabled={cartItems.length === 0}
            onClick={() => setMobileCartOpen((prev) => !prev)}
            className="flex-1 text-left disabled:opacity-60"
          >
            <p className="text-xs text-[#795548] font-medium">
              {cartItems.length === 0
                ? "쿠키를 선택하세요"
                : `${totalCount}개 선택됨 · ${mobileCartOpen ? "접기 ▼" : "내역 보기 ▲"}`}
            </p>
            <p className="text-xl font-extrabold text-[#5C3A21]">
              {formatWon(totalAmount)}
            </p>
          </button>

          <button
            type="button"
            disabled={cartItems.length === 0 || isSubmitting}
            onClick={handleCompleteSale}
            className="shrink-0 rounded-2xl bg-[#D97706] px-6 py-3.5 text-base font-extrabold text-white shadow-sm transition-colors hover:bg-[#B45309] disabled:cursor-not-allowed disabled:bg-[#E5D5C5] disabled:text-[#9E8B7B]"
          >
            {isSubmitting ? "처리 중..." : "판매 완료"}
          </button>
        </div>
      </div>
    </div>
  );
}
