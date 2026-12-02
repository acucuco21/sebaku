import ProductsClient from "@/components/ProductsClient";
import { getProducts } from "@/lib/store";

export default function ProductsPage() {
  const products = getProducts();
  return <ProductsClient initialProducts={products} />;
}
