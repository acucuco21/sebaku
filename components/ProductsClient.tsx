"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Product } from "@/lib/store";
import { DEFAULT_EMOJI, EMOJI_PRESETS, formatWon } from "@/lib/format";

interface ProductsClientProps {
  initialProducts: Product[];
}

type AuthStatus = "loading" | "unauthenticated" | "authenticated";

export default function ProductsClient({
  initialProducts,
}: ProductsClientProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [sellerEmail, setSellerEmail] = useState("");

  // 로그인 폼 상태
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // 상품 목록 상태
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [isLoading, setIsLoading] = useState(false);

  // 새 상품 추가 상태
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newEmoji, setNewEmoji] = useState<string>(DEFAULT_EMOJI);
  const [isAdding, setIsAdding] = useState(false);

  // 수정 상태
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editEmoji, setEditEmoji] = useState<string>(DEFAULT_EMOJI);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // 삭제 확인 상태
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/products", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (data && Array.isArray(data.products)) {
        setProducts(data.products);
      }
    } catch {
      // ignore initial load failure
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.authenticated && data.user?.email) {
          setSellerEmail(data.user.email);
          setAuthStatus("authenticated");
          void loadProducts();
        } else {
          setAuthStatus("unauthenticated");
        }
      })
      .catch(() => {
        if (active) setAuthStatus("unauthenticated");
      });

    return () => {
      active = false;
    };
  }, [loadProducts]);

  function handleExpiredSession() {
    setAuthStatus("unauthenticated");
    setSellerEmail("");
    setProducts([]);
    setEditingId(null);
    setConfirmDeleteId(null);
    setErrorMsg(null);
    setLoginError("로그인이 만료되었습니다. 다시 로그인해 주세요.");
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (isLoggingIn) return;
    setLoginError(null);

    if (!loginEmail.trim() || !loginPassword) {
      setLoginError("이메일과 비밀번호를 입력해 주세요.");
      return;
    }

    setIsLoggingIn(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setLoginError(data.error || "로그인에 실패했습니다.");
        return;
      }

      setSellerEmail(data.user?.email ?? loginEmail.trim());
      setLoginPassword("");
      setAuthStatus("authenticated");
      setErrorMsg(null);
      await loadProducts();
    } catch {
      setLoginError("서버와 통신하지 못했습니다.");
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setAuthStatus("unauthenticated");
      setSellerEmail("");
      setProducts([]);
      setEditingId(null);
      setConfirmDeleteId(null);
      setErrorMsg(null);
      setLoginError(null);
      setIsLoggingOut(false);
    }
  }

  async function handleAddProduct(e: FormEvent) {
    e.preventDefault();
    if (isAdding) return;
    setErrorMsg(null);

    const parsedPrice = Number(newPrice.replaceAll(",", "").trim());
    if (!newName.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMsg("상품 이름과 0원 이상의 가격을 입력해 주세요.");
      return;
    }

    setIsAdding(true);
    try {
      const response = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          price: Math.round(parsedPrice),
          emoji: newEmoji,
        }),
      });
      if (response.status === 401) {
        handleExpiredSession();
        return;
      }
      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(data.error || "상품 추가에 실패했습니다.");
        return;
      }

      setProducts((prev) => [...prev, data.product]);
      setNewName("");
      setNewPrice("");
      setNewEmoji(DEFAULT_EMOJI);
    } catch {
      setErrorMsg("서버와 통신하지 못했습니다.");
    } finally {
      setIsAdding(false);
    }
  }

  function startEdit(product: Product) {
    setErrorMsg(null);
    setConfirmDeleteId(null);
    setEditingId(product.id);
    setEditName(product.name);
    setEditPrice(String(product.price));
    setEditEmoji(product.emoji || DEFAULT_EMOJI);
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function handleSaveEdit(id: string) {
    if (isSavingEdit) return;
    setErrorMsg(null);

    const parsedPrice = Number(editPrice.replaceAll(",", "").trim());
    if (!editName.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMsg("상품 이름과 0원 이상의 가격을 입력해 주세요.");
      return;
    }

    setIsSavingEdit(true);
    try {
      const response = await fetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          name: editName.trim(),
          price: Math.round(parsedPrice),
          emoji: editEmoji,
        }),
      });
      if (response.status === 401) {
        handleExpiredSession();
        return;
      }
      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(data.error || "상품 수정에 실패했습니다.");
        return;
      }

      setProducts((prev) =>
        prev.map((p) => (p.id === id ? data.product : p))
      );
      setEditingId(null);
    } catch {
      setErrorMsg("서버와 통신하지 못했습니다.");
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleDelete(id: string) {
    setErrorMsg(null);
    try {
      const response = await fetch(
        `/api/products?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (response.status === 401) {
        handleExpiredSession();
        return;
      }
      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(data.error || "상품 삭제에 실패했습니다.");
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== id));
      setConfirmDeleteId(null);
    } catch {
      setErrorMsg("서버와 통신하지 못했습니다.");
    }
  }

  if (authStatus === "loading") {
    return (
      <div className="max-w-md mx-auto mt-8 rounded-3xl border border-[#EAD7C3] bg-white p-8 text-center shadow-xs">
        <p className="text-3xl mb-2">🍪</p>
        <p className="text-sm font-semibold text-[#795548]">
          판매자 로그인 상태를 확인하는 중...
        </p>
      </div>
    );
  }

  if (authStatus === "unauthenticated") {
    return (
      <div className="max-w-md mx-auto mt-4 sm:mt-8">
        <section className="rounded-3xl border border-[#EAD7C3] bg-white p-6 shadow-xs space-y-5">
          <div className="text-center space-y-1.5">
            <p className="text-4xl" aria-hidden="true">
              🔐
            </p>
            <h1 className="font-[family-name:var(--font-display)] text-2xl text-[#5C3A21]">
              판매자 로그인
            </h1>
            <p className="text-xs sm:text-sm text-[#795548]">
              상품 추가·수정·삭제는 로그인한 판매자만 이용할 수 있습니다.
            </p>
          </div>

          {loginError && (
            <div
              role="alert"
              className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
            >
              ⚠️ {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="seller-email"
                className="block text-xs font-bold text-[#795548] mb-1.5"
              >
                판매자 이메일
              </label>
              <input
                id="seller-email"
                type="email"
                autoComplete="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="seller@example.com"
                className="w-full rounded-xl border border-[#EAD7C3] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#3E2723] placeholder:text-[#B8A28E] focus:border-[#D97706] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="seller-password"
                className="block text-xs font-bold text-[#795548] mb-1.5"
              >
                비밀번호
              </label>
              <input
                id="seller-password"
                type="password"
                autoComplete="current-password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="비밀번호 입력"
                className="w-full rounded-xl border border-[#EAD7C3] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#3E2723] placeholder:text-[#B8A28E] focus:border-[#D97706] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full rounded-2xl bg-[#D97706] py-3.5 text-sm font-extrabold text-white shadow-xs hover:bg-[#B45309] disabled:opacity-60 transition-colors"
            >
              {isLoggingIn ? "로그인 중..." : "판매자 로그인"}
            </button>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-[family-name:var(--font-display)] text-2xl text-[#5C3A21]">
          상품 관리
        </h1>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#EAD7C3] bg-[#FDF2E4] px-3 py-1.5 text-xs font-bold text-[#5C3A21]">
            <span aria-hidden="true">👤</span>
            <span>{sellerEmail}</span>
          </span>
          <button
            type="button"
            disabled={isLoggingOut}
            onClick={handleLogout}
            className="rounded-xl border border-[#EAD7C3] bg-white px-3 py-1.5 text-xs font-bold text-[#795548] hover:bg-[#FDF2E4] disabled:opacity-60 transition-colors"
          >
            {isLoggingOut ? "로그아웃 중..." : "로그아웃"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
        >
          ⚠️ {errorMsg}
        </div>
      )}

      {/* 새 상품 추가 폼 */}
      <section className="rounded-3xl border border-[#EAD7C3] bg-white p-5 shadow-xs">
        <h2 className="font-bold text-base text-[#5C3A21] mb-4">
          새 쿠키 추가
        </h2>
        <form onSubmit={handleAddProduct} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label
                htmlFor="new-product-name"
                className="block text-xs font-bold text-[#795548] mb-1.5"
              >
                상품 이름
              </label>
              <input
                id="new-product-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="예: 말차초코쿠키(5개입)"
                className="w-full rounded-xl border border-[#EAD7C3] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#3E2723] placeholder:text-[#B8A28E] focus:border-[#D97706] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="new-product-price"
                className="block text-xs font-bold text-[#795548] mb-1.5"
              >
                가격 (원)
              </label>
              <input
                id="new-product-price"
                type="number"
                min={0}
                step={100}
                inputMode="numeric"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="5000"
                className="w-full rounded-xl border border-[#EAD7C3] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#3E2723] placeholder:text-[#B8A28E] focus:border-[#D97706] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={isAdding}
                className="w-full rounded-xl bg-[#D97706] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#B45309] disabled:opacity-60 transition-colors"
              >
                {isAdding ? "추가 중..." : "추가"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#795548] mr-1">
              이모지 (기본 🍪):
            </span>
            {EMOJI_PRESETS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => setNewEmoji(emoji)}
                className={`h-9 w-9 rounded-xl border text-lg transition-all ${
                  newEmoji === emoji
                    ? "border-[#D97706] bg-[#FDF2E4] ring-2 ring-[#D97706]/25 scale-105"
                    : "border-[#EAD7C3] bg-white hover:bg-[#FFFDF9]"
                }`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </form>
      </section>

      {/* 등록된 상품 목록 */}
      <section className="rounded-3xl border border-[#EAD7C3] bg-white shadow-xs overflow-hidden">
        <div className="border-b border-[#F3E5D8] px-5 py-3.5 flex items-center justify-between">
          <h2 className="font-bold text-base text-[#5C3A21]">
            등록된 상품 ({products.length}개)
          </h2>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-[#8D6E63] text-sm">
            상품 목록을 불러오는 중...
          </div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center text-[#8D6E63] text-sm">
            등록된 상품이 없습니다. 위에서 새 쿠키를 추가해 보세요.
          </div>
        ) : (
          <ul className="divide-y divide-[#F3E5D8]">
            {products.map((product) => {
              const isEditing = editingId === product.id;

              if (isEditing) {
                return (
                  <li key={product.id} className="p-5 bg-[#FFFDF9] space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label="상품 이름 수정"
                          className="w-full rounded-xl border border-[#D97706] bg-white px-3.5 py-2 text-sm text-[#3E2723] focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <input
                          type="number"
                          min={0}
                          step={100}
                          inputMode="numeric"
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          aria-label="상품 가격 수정"
                          className="w-full rounded-xl border border-[#D97706] bg-white px-3.5 py-2 text-sm text-[#3E2723] focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isSavingEdit}
                          onClick={() => handleSaveEdit(product.id)}
                          className="flex-1 rounded-xl bg-[#D97706] px-3 py-2 text-xs font-extrabold text-white hover:bg-[#B45309]"
                        >
                          저장
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="flex-1 rounded-xl border border-[#EAD7C3] bg-white px-3 py-2 text-xs font-bold text-[#5C3A21] hover:bg-[#FDF2E4]"
                        >
                          취소
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {EMOJI_PRESETS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setEditEmoji(emoji)}
                          className={`h-8 w-8 rounded-lg border text-base ${
                            editEmoji === emoji
                              ? "border-[#D97706] bg-[#FDF2E4]"
                              : "border-[#EAD7C3] bg-white"
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={product.id}
                  className="px-5 py-4 flex items-center justify-between gap-3 hover:bg-[#FFFDF9]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FDF2E4] text-2xl border border-[#F3E5D8]"
                      aria-hidden="true"
                    >
                      {product.emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-sm sm:text-base text-[#3E2723] truncate">
                        {product.name}
                      </p>
                      <p className="text-sm font-extrabold text-[#B45309]">
                        {formatWon(product.price)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(product)}
                      className="rounded-xl border border-[#EAD7C3] bg-white px-3 py-2 text-xs font-bold text-[#5C3A21] hover:bg-[#FDF2E4]"
                    >
                      수정
                    </button>

                    {confirmDeleteId === product.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDelete(product.id)}
                          className="rounded-xl bg-[#DC2626] px-3 py-2 text-xs font-bold text-white hover:bg-[#B91C1C]"
                        >
                          삭제 확인
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-xl border border-[#EAD7C3] bg-white px-2.5 py-2 text-xs font-semibold text-[#795548]"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(product.id)}
                        className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2]"
                      >
                        삭제
                      </button>
                    )}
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
