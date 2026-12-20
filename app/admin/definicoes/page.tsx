import type { Metadata } from "next";
import SettingsPanel from "../SettingsPanel";

export const metadata: Metadata = { title: "Definições" };

export default function Page() {
  return <SettingsPanel />;
}
