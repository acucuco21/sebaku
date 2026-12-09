import { NextRequest, NextResponse } from "next/server";
import { getSellerSession, setAuthCookies } from "@/lib/auth";
import {
  addProduct,
  deleteProduct,
  getProducts,
  updateProduct,
} from "@/lib/store";

function parseProductInput(body: unknown): {
  name: string;
  price: number;
  emoji?: string;
} | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  const price =
    typeof record.price === "number"
      ? record.price
      : typeof record.price === "string"
        ? Number(record.price.replaceAll(",", "").trim())
        : NaN;
  const emoji =
    typeof record.emoji === "string" ? record.emoji.trim() : undefined;

  if (!name || !Number.isFinite(price) || price < 0) {
    return null;
  }

  return { name, price: Math.round(price), emoji };
}

export async function GET() {
  try {
    const products = await getProducts();
    return NextResponse.json({ products });
  } catch (error) {
    console.error("GET /api/products error:", error);
    return NextResponse.json(
      { error: "상품 목록을 불러오지 못했습니다." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = await getSellerSession();
  if (!session) {
    return NextResponse.json(
      { error: "판매자 로그인이 필요합니다." },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = parseProductInput(body);
  if (!parsed) {
    return NextResponse.json(
      { error: "상품 이름과 올바른 가격(0원 이상)을 입력해 주세요." },
      { status: 400 }
    );
  }

  try {
    const product = await addProduct(parsed, session.accessToken);
    const response = NextResponse.json({ product }, { status: 201 });
    if (session.refreshedTokens) {
      setAuthCookies(response, session.refreshedTokens);
    }
    return response;
  } catch (error) {
    console.error("POST /api/products error:", error);
    return NextResponse.json(
      { error: "상품을 추가하지 못했습니다." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getSellerSession();
  if (!session) {
    return NextResponse.json(
      { error: "판매자 로그인이 필요합니다." },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const id =
    typeof (body as Record<string, unknown>).id === "string"
      ? ((body as Record<string, unknown>).id as string)
      : "";
  const parsed = parseProductInput(body);

  if (!id || !parsed) {
    return NextResponse.json(
      { error: "상품 ID, 이름, 올바른 가격을 확인해 주세요." },
      { status: 400 }
    );
  }

  try {
    const updated = await updateProduct(id, parsed, session.accessToken);
    if (!updated) {
      return NextResponse.json(
        { error: "해당 상품을 찾을 수 없습니다." },
        { status: 404 }
      );
    }

    const response = NextResponse.json({ product: updated });
    if (session.refreshedTokens) {
      setAuthCookies(response, session.refreshedTokens);
    }
    return response;
  } catch (error) {
    console.error("PATCH /api/products error:", error);
    return NextResponse.json(
      { error: "상품을 수정하지 못했습니다." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSellerSession();
  if (!session) {
    return NextResponse.json(
      { error: "판매자 로그인이 필요합니다." },
      { status: 401 }
    );
  }

  let id = request.nextUrl.searchParams.get("id") ?? "";
  if (!id) {
    const body = await request.json().catch(() => null);
    if (
      body &&
      typeof body === "object" &&
      typeof (body as Record<string, unknown>).id === "string"
    ) {
      id = (body as Record<string, unknown>).id as string;
    }
  }

  if (!id) {
    return NextResponse.json(
      { error: "상품 ID가 필요합니다." },
      { status: 400 }
    );
  }

  try {
    const removed = await deleteProduct(id, session.accessToken);
    if (!removed) {
      return NextResponse.json(
        { error: "해당 상품을 찾을 수 없습니다." },
        { status: 404 }
      );
    }

    const response = NextResponse.json({ ok: true });
    if (session.refreshedTokens) {
      setAuthCookies(response, session.refreshedTokens);
    }
    return response;
  } catch (error) {
    console.error("DELETE /api/products error:", error);
    return NextResponse.json(
      { error: "상품을 삭제하지 못했습니다." },
      { status: 500 }
    );
  }
}
