// The stock line on a product page: in stock (and how many, when few are
// left), on pre-sale (with its countdown and expected arrival), or sold out.
// Products whose stock is not tracked show nothing, as before.

import Countdown from "./Countdown";
import { LOW_STOCK, type Availability } from "@/lib/catalog";
import { formatMonth } from "@/lib/types";

export default function AvailabilityNote({ availability: a }: { availability: Availability }) {
  if (a.kind === "untracked") return null;

  if (a.kind === "sold_out") {
    return (
      <Box tone="neutral" icon="block" title="Esgotado">
        De momento não temos este produto. Volte a ver em breve.
      </Box>
    );
  }

  if (a.kind === "in_stock") {
    return (
      <Box tone="primary" icon="inventory_2" title={a.qty <= LOW_STOCK ? (a.qty === 1 ? "Última unidade em stock" : "Últimas " + a.qty + " em stock") : "Em stock"}>
        Pronto a enviar depois de confirmado o pagamento.
        {a.batch && (
          <>
            {" "}
            Precisa de mais? As unidades a mais ficam em pré-venda (
            {a.batch.name}).
          </>
        )}
      </Box>
    );
  }

  return (
    <Box tone="secondary" icon="schedule" title={"Pré-venda · " + a.batch.name}>
      <span className="font-label-md text-label-md text-on-surface">
        <Countdown to={a.batch.closesAt} prefix="Encomendas fecham em" closedText="Encomendas fechadas" />
      </span>
      {a.batch.expectedArrival && (
        <> · chegada prevista em {formatMonth(a.batch.expectedArrival)}</>
      )}
      {a.room !== null && a.room <= 20 && (
        <> · {a.room === 1 ? "resta 1 unidade" : "restam " + a.room + " unidades"}</>
      )}
      {a.batch.description && <span className="block mt-1">{a.batch.description}</span>}
    </Box>
  );
}

function Box({
  tone,
  icon,
  title,
  children,
}: {
  tone: "primary" | "secondary" | "neutral";
  icon: string;
  title: string;
  children: React.ReactNode;
}) {
  const cls =
    tone === "primary"
      ? "bg-primary-container/50 border-primary/30"
      : tone === "secondary"
        ? "bg-secondary-fixed/50 border-secondary-fixed-dim/60"
        : "bg-surface-container-high border-outline-variant/50";
  return (
    <div className={"rounded-xl border px-3 py-2.5 flex gap-2.5 items-start " + cls}>
      <span className="material-symbols-outlined text-[20px] text-on-surface mt-0.5">{icon}</span>
      <div className="min-w-0">
        <div className="font-label-md text-label-md text-on-surface">{title}</div>
        <div className="font-label-sm text-label-sm text-on-surface-variant mt-0.5">{children}</div>
      </div>
    </div>
  );
}
