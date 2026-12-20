import type { Metadata } from "next";
import StockPanel from "../StockPanel";

export const metadata: Metadata = { title: "Stock e alertas" };

export default function Page() {
  return <StockPanel />;
}
