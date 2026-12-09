import { NextRequest, NextResponse } from "next/server";
import { isTodayKST } from "@/lib/format";
import { addSale, getSales } from "@/lib/store";

export interface ProductSalesSummary {
  productId: string;
  name: string;
  emoji: string;
  quantity: number;
  amount: number;
}

export async function GET() {
  try {
    const sales = await getSales();
    const todaySales = sales.filter((sale) => isTodayKST(sale.createdAt));

    const todayTotalAmount = todaySales.reduce(
      (sum, sale) => sum + sale.totalAmount,
      0
    );

    const summaryMap = new Map<string, ProductSalesSummary>();
    for (const sale of todaySales) {
      for (const item of sale.items) {
        const existing = summaryMap.get(item.productId);
        if (existing) {
          existing.quantity += item.quantity;
          existing.amount += item.price * item.quantity;
        } else {
          summaryMap.set(item.productId, {
            productId: item.productId,
            name: item.name,
            emoji: item.emoji,
            quantity: item.quantity,
            amount: item.price * item.quantity,
          });
        }
      }
    }

    return NextResponse.json({
      sales,
      todayTotalAmount,
      todayProductSummary: Array.from(summaryMap.values()),
    });
  } catch (error) {
    console.error("GET /api/sales error:", error);
    return NextResponse.json(
      { error: "판매 기록을 불러오지 못했습니다." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const rawItems =
    body &&
    typeof body === "object" &&
    Array.isArray((body as Record<string, unknown>).items)
      ? ((body as Record<string, unknown>).items as unknown[])
      : null;

  if (!rawItems) {
    return NextResponse.json(
      { error: "판매할 상품 목록이 필요합니다." },
      { status: 400 }
    );
  }

  const normalized = rawItems
    .filter(
      (item): item is { productId: string; quantity: number } =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as Record<string, unknown>).productId === "string" &&
        typeof (item as Record<string, unknown>).quantity === "number"
    )
    .map((item) => ({
      productId: item.productId,
      quantity: Math.floor(item.quantity),
    }));

  try {
    const record = await addSale(normalized);
    if (!record) {
      return NextResponse.json(
        { error: "유효한 판매 상품이 없습니다. 상품을 다시 확인해 주세요." },
        { status: 400 }
      );
    }

    return NextResponse.json({ sale: record }, { status: 201 });
  } catch (error) {
    console.error("POST /api/sales error:", error);
    return NextResponse.json(
      { error: "판매 기록을 저장하지 못했습니다." },
      { status: 500 }
    );
  }
}
