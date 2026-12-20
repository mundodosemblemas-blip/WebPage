// Reassurance strip, the way commercial storefronts run one above the footer.
// Every claim here is one the site actually keeps — no invented guarantees.

const PROMISES = [
  {
    icon: "sailing",
    title: "Receba na sua ilha",
    text: "Entrega ou levantamento em todas as ilhas de Cabo Verde.",
  },
  {
    icon: "account_balance",
    title: "Pagamento por transferência",
    text: "Reservamos os produtos e tem 5 dias para pagar. Envie o comprovativo online.",
  },
  {
    icon: "schedule",
    title: "Pré-venda",
    text: "Quando abrimos uma encomenda, pode reservar o que não temos em stock.",
  },
  {
    icon: "mail",
    title: "Acompanhe o pedido",
    text: "Recebe um e-mail a cada passo e um link direto para o seu pedido.",
  },
];

export default function PromoStrip() {
  return (
    <section className="bg-surface-container-low border-y border-outline-variant/30">
      <div className="max-w-5xl mx-auto w-full px-margin-mobile py-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {PROMISES.map((p) => (
          <div key={p.icon} className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-full bg-primary-container text-on-primary-container grid place-items-center flex-none">
              <span className="material-symbols-outlined text-[20px]">{p.icon}</span>
            </span>
            <div className="min-w-0">
              <h3 className="font-label-md text-label-md text-on-surface">{p.title}</h3>
              <p className="font-label-sm text-label-sm text-on-surface-variant">{p.text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
