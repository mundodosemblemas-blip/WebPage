import type { Metadata } from "next";
import OrdersPanel from "../OrdersPanel";

export const metadata: Metadata = { title: "Pedidos" };

export default function Page() {
  return <OrdersPanel />;
}
