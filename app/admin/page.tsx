import type { Metadata } from "next";
import DashboardPanel from "./DashboardPanel";

export const metadata: Metadata = { title: "Painel" };

export default function Page() {
  return <DashboardPanel />;
}
