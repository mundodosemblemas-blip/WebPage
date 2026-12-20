import type { Metadata } from "next";
import HomePanel from "../HomePanel";

export const metadata: Metadata = { title: "Montra" };

export default function Page() {
  return <HomePanel />;
}
