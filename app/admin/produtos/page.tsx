import type { Metadata } from "next";
import ProductsPanel from "../ProductsPanel";

export const metadata: Metadata = { title: "Produtos" };

export default function Page() {
  return <ProductsPanel />;
}
