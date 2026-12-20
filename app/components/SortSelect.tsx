"use client";

// The "order by" picker on listing pages. The server works out the URL for
// each option (keeping the current filters, dropping the page number), so this
// only has to navigate.

import { useRouter } from "next/navigation";
import { SORT_OPTIONS, type SortOption } from "@/lib/catalog";

export default function SortSelect({
  value,
  hrefs,
}: {
  value: SortOption;
  hrefs: Record<SortOption, string>;
}) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant">
      <span className="hidden sm:inline">Ordenar por</span>
      <select
        value={value}
        onChange={(e) => router.push(hrefs[e.target.value as SortOption])}
        aria-label="Ordenar por"
        className="bg-surface-container-low border border-outline-variant/40 rounded-lg px-2 py-1.5 font-label-sm text-label-sm text-on-surface outline-none focus:border-primary"
      >
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
