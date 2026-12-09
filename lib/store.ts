import { DEFAULT_EMOJI } from "./format";

export interface Product {
  id: string;
  name: string;
  price: number;
  emoji: string;
}

export interface SaleItem {
  productId: string;
  name: string;
  emoji: string;
  price: number;
  quantity: number;
}

export interface SaleRecord {
  id: string;
  createdAt: string;
  items: SaleItem[];
  totalAmount: number;
}

interface SupabaseProductRow {
  id: string;
  name: string;
  price: number;
  emoji: string;
}

interface SupabaseSaleItemRow {
  product_id: string;
  name: string;
  emoji: string;
  price: number;
  quantity: number;
}

interface SupabaseSaleRow {
  id: string;
  created_at: string;
  total_amount: number;
  sale_items?: SupabaseSaleItemRow[];
}

function getSupabaseConfig(): { url: string; apiKey: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const apiKey = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !apiKey) {
    throw new Error(
      "SUPABASE_URL 또는 SUPABASE_PUBLISHABLE_KEY 환경 변수가 설정되지 않았습니다."
    );
  }

  return { url, apiKey };
}

async function supabaseFetch<T>(
  path: string,
  init: RequestInit = {},
  accessToken?: string
): Promise<T> {
  const { url, apiKey } = getSupabaseConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", apiKey);
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(
      `Supabase 요청 실패 (${response.status}): ${errorText || response.statusText}`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

function mapProductRow(row: SupabaseProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    emoji: row.emoji,
  };
}

export async function getProducts(): Promise<Product[]> {
  const rows = await supabaseFetch<SupabaseProductRow[]>(
    "products?select=id,name,price,emoji&order=created_at.asc,id.asc"
  );
  return (rows ?? []).map(mapProductRow);
}

export async function addProduct(
  input: {
    name: string;
    price: number;
    emoji?: string;
  },
  accessToken: string
): Promise<Product> {
  const rows = await supabaseFetch<SupabaseProductRow[]>(
    "products",
    {
      method: "POST",
      headers: {
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        name: input.name.trim(),
        price: Math.round(input.price),
        emoji: input.emoji?.trim() || DEFAULT_EMOJI,
      }),
    },
    accessToken
  );

  if (!rows || rows.length === 0) {
    throw new Error("상품을 저장하지 못했습니다.");
  }

  return mapProductRow(rows[0]);
}

export async function updateProduct(
  id: string,
  input: { name: string; price: number; emoji?: string },
  accessToken: string
): Promise<Product | null> {
  const payload: Record<string, unknown> = {
    name: input.name.trim(),
    price: Math.round(input.price),
  };
  if (input.emoji?.trim()) {
    payload.emoji = input.emoji.trim();
  }

  const rows = await supabaseFetch<SupabaseProductRow[]>(
    `products?id=eq.${encodeURIComponent(id)}&select=id,name,price,emoji`,
    {
      method: "PATCH",
      headers: {
        Prefer: "return=representation",
      },
      body: JSON.stringify(payload),
    },
    accessToken
  );

  if (!rows || rows.length === 0) {
    return null;
  }

  return mapProductRow(rows[0]);
}

export async function deleteProduct(
  id: string,
  accessToken: string
): Promise<boolean> {
  const rows = await supabaseFetch<SupabaseProductRow[]>(
    `products?id=eq.${encodeURIComponent(id)}&select=id`,
    {
      method: "DELETE",
      headers: {
        Prefer: "return=representation",
      },
    },
    accessToken
  );

  return Array.isArray(rows) && rows.length > 0;
}

export async function getSales(): Promise<SaleRecord[]> {
  const rows = await supabaseFetch<SupabaseSaleRow[]>(
    "sales?select=id,created_at,total_amount,sale_items(product_id,name,emoji,price,quantity)&order=created_at.desc"
  );

  return (rows ?? []).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    totalAmount: row.total_amount,
    items: (row.sale_items ?? []).map((item) => ({
      productId: item.product_id,
      name: item.name,
      emoji: item.emoji,
      price: item.price,
      quantity: item.quantity,
    })),
  }));
}

export async function addSale(
  itemsInput: { productId: string; quantity: number }[]
): Promise<SaleRecord | null> {
  const result = await supabaseFetch<SaleRecord | null>("rpc/create_sale", {
    method: "POST",
    body: JSON.stringify({
      p_items: itemsInput,
    }),
  });

  return result ?? null;
}
