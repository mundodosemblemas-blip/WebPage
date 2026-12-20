import type { Metadata } from "next";
import AdminGate from "../components/AdminGate";
import AdminShell from "./AdminShell";

// Every /admin page: behind the password, inside the admin frame, and never
// indexed by search engines.
export const metadata: Metadata = {
  title: { default: "Administração", template: "%s · Administração" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate>
      <AdminShell>{children}</AdminShell>
    </AdminGate>
  );
}
