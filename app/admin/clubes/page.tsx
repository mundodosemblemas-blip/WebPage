import type { Metadata } from "next";
import ClubsPanel from "../ClubsPanel";

export const metadata: Metadata = { title: "Clubes" };

export default function Page() {
  return <ClubsPanel />;
}
