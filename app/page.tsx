import PosClient from "@/components/PosClient";
import { getProducts } from "@/lib/store";

export default function SalesPage() {
  const products = getProducts();
  return <PosClient initialProducts={products} />;
}
