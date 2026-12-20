import type { Metadata } from "next";
import PurchasesPanel from "../PurchasesPanel";

export const metadata: Metadata = { title: "Compras" };

export default function Page() {
  return <PurchasesPanel />;
}
