import type { Metadata } from "next";
import BatchesPanel from "../BatchesPanel";

export const metadata: Metadata = { title: "Pré-vendas" };

export default function Page() {
  return <BatchesPanel />;
}
