import Link from "next/link";

export interface Crumb {
  label: string;
  href?: string; // the last crumb (the current page) has none
}

export default function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Caminho" className="min-w-0">
      <ol className="flex flex-wrap items-center gap-1 font-label-sm text-label-sm text-on-surface-variant">
        {items.map((c, i) => (
          <li key={i} className="flex items-center gap-1 min-w-0">
            {i > 0 && (
              <span className="material-symbols-outlined text-[14px] text-outline" aria-hidden>
                chevron_right
              </span>
            )}
            {c.href ? (
              <Link href={c.href} className="hover:text-primary hover:underline truncate">
                {c.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-on-surface truncate">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
