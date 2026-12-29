import type { Metadata } from "next";
import BannersPanel from "../BannersPanel";

export const metadata: Metadata = { title: "Banners" };

export default function Page() {
  return <BannersPanel />;
}
