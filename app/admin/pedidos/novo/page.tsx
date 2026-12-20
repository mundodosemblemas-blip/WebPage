import type { Metadata } from "next";
import ManualOrderPanel from "../../ManualOrderPanel";

export const metadata: Metadata = { title: "Novo pedido" };

export default function Page() {
  return <ManualOrderPanel />;
}
