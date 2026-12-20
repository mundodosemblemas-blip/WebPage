import type { Metadata } from "next";
import PagesPanel from "../PagesPanel";

export const metadata: Metadata = { title: "Páginas" };

export default function Page() {
  return <PagesPanel />;
}
