import { NextRequest, NextResponse } from "next/server";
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
  const emoji = typeof record.emoji === "string" ? record.emoji.trim() : undefined;

  if (!name || !Number.isFinite(price) || price < 0) {
    return null;
  }

  return { name, price: Math.round(price), emoji };
}

export async function GET() {
  return NextResponse.json({ products: getProducts() });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = parseProductInput(body);
  if (!parsed) {
    return NextResponse.json(
      { error: "상품 이름과 올바른 가격(0원 이상)을 입력해 주세요." },
      { status: 400 }
    );
  }

  const product = addProduct(parsed);
  return NextResponse.json({ product }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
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

  const updated = updateProduct(id, parsed);
  if (!updated) {
    return NextResponse.json(
      { error: "해당 상품을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  return NextResponse.json({ product: updated });
}

export async function DELETE(request: NextRequest) {
  let id = request.nextUrl.searchParams.get("id") ?? "";
  if (!id) {
    const body = await request.json().catch(() => null);
    if (body && typeof body === "object" && typeof (body as Record<string, unknown>).id === "string") {
      id = (body as Record<string, unknown>).id as string;
    }
  }

  if (!id) {
    return NextResponse.json({ error: "상품 ID가 필요합니다." }, { status: 400 });
  }

  const removed = deleteProduct(id);
  if (!removed) {
    return NextResponse.json(
      { error: "해당 상품을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true });
}
