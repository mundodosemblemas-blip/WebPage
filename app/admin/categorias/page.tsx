import type { Metadata } from "next";
import CategoriesPanel from "../CategoriesPanel";

export const metadata: Metadata = { title: "Categorias" };

export default function Page() {
  return <CategoriesPanel />;
}
