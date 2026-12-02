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

interface SebakuMemoryStore {
  products: Product[];
  sales: SaleRecord[];
  nextProductSeq: number;
  nextSaleSeq: number;
}

const INITIAL_PRODUCTS: Product[] = [
  { id: "cookie-1", name: "호두초코쿠키(5개입)", price: 5000, emoji: "🍪" },
  { id: "cookie-2", name: "호두크렌베리쿠키(5개입)", price: 5000, emoji: "🫐" },
  { id: "cookie-3", name: "아몬드쿠키(5개입)", price: 5000, emoji: "🥜" },
];

declare global {
  var __sebakuStore: SebakuMemoryStore | undefined;
}

function getStore(): SebakuMemoryStore {
  if (!globalThis.__sebakuStore) {
    globalThis.__sebakuStore = {
      products: INITIAL_PRODUCTS.map((p) => ({ ...p })),
      sales: [],
      nextProductSeq: 4,
      nextSaleSeq: 1,
    };
  }
  return globalThis.__sebakuStore;
}

export function getProducts(): Product[] {
  return getStore().products.map((p) => ({ ...p }));
}

export function addProduct(input: {
  name: string;
  price: number;
  emoji?: string;
}): Product {
  const store = getStore();
  const product: Product = {
    id: `cookie-${store.nextProductSeq++}`,
    name: input.name.trim(),
    price: Math.round(input.price),
    emoji: input.emoji?.trim() || DEFAULT_EMOJI,
  };
  store.products.push(product);
  return { ...product };
}

export function updateProduct(
  id: string,
  input: { name: string; price: number; emoji?: string }
): Product | null {
  const store = getStore();
  const target = store.products.find((p) => p.id === id);
  if (!target) return null;

  target.name = input.name.trim();
  target.price = Math.round(input.price);
  if (input.emoji?.trim()) {
    target.emoji = input.emoji.trim();
  }
  return { ...target };
}

export function deleteProduct(id: string): boolean {
  const store = getStore();
  const idx = store.products.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  store.products.splice(idx, 1);
  return true;
}

export function getSales(): SaleRecord[] {
  return getStore().sales.map((sale) => ({
    ...sale,
    items: sale.items.map((item) => ({ ...item })),
  }));
}

export function addSale(
  itemsInput: { productId: string; quantity: number }[]
): SaleRecord | null {
  const store = getStore();
  const resolvedItems: SaleItem[] = [];

  for (const entry of itemsInput) {
    if (!Number.isInteger(entry.quantity) || entry.quantity <= 0) {
      continue;
    }
    const product = store.products.find((p) => p.id === entry.productId);
    if (!product) {
      continue;
    }
    const existing = resolvedItems.find((item) => item.productId === product.id);
    if (existing) {
      existing.quantity += entry.quantity;
    } else {
      resolvedItems.push({
        productId: product.id,
        name: product.name,
        emoji: product.emoji,
        price: product.price,
        quantity: entry.quantity,
      });
    }
  }

  if (resolvedItems.length === 0) {
    return null;
  }

  const totalAmount = resolvedItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  const record: SaleRecord = {
    id: `sale-${store.nextSaleSeq++}`,
    createdAt: new Date().toISOString(),
    items: resolvedItems,
    totalAmount,
  };

  store.sales.unshift(record);
  return {
    ...record,
    items: record.items.map((item) => ({ ...item })),
  };
}
