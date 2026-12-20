"use client";

// The help pages' text. Envios and Pagamentos already show the real delivery
// prices and payment rules; text here is an optional introduction above them.
// Trocas, Privacidade and Sobre nós exist on the site only once written here.
//
// "Usar modelo" fills in a starting draft. Everything only the shop can say
// (deadlines, who to contact, what happens in each case) is left in
// [square brackets], and the server refuses to save a page that still has one
// — so a policy is never published half-filled.

import { useCallback, useEffect, useState } from "react";
import SimpleText from "../components/SimpleText";
import { PageHeader } from "./ui";
import { HELP_PAGES, helpHref, type HelpPageKey, type PagesContent } from "@/lib/types";

const TEMPLATES: Partial<Record<HelpPageKey, string>> = {
  envios: [
    "Enviamos para todas as ilhas de Cabo Verde. Os produtos em stock seguem depois de confirmarmos o pagamento; os de pré-venda seguem quando a encomenda chegar.",
    "",
    "[Indique aqui o prazo habitual de envio e a transportadora que usa.]",
  ].join("\n"),
  trocas: [
    "## Produto com defeito ou errado",
    "Se receber um produto com defeito ou diferente do que encomendou, fale connosco até [número] dias depois de o receber, com uma foto do produto e o código do pedido (MDE-…).",
    "[Explique o que faz nesse caso: troca por outro igual, reembolso, quem paga os portes.]",
    "",
    "## Desistir de uma compra",
    "[Indique se aceita devoluções de produtos em bom estado, em que prazo, e quem paga os portes.]",
    "",
    "## Pré-venda",
    "[Indique o que acontece se o cliente desistir de uma reserva de pré-venda depois de pagar.]",
    "",
    "## Como pedir",
    "Envie-nos uma mensagem pelo WhatsApp ou por e-mail com o código do pedido.",
  ].join("\n"),
  privacidade: [
    "## Que dados guardamos",
    "Quando faz um pedido guardamos o nome, o e-mail, o telefone, o clube, a ilha e a morada de entrega, e os produtos escolhidos. Se enviar um comprovativo de transferência, guardamos também esse ficheiro, num espaço privado.",
    "",
    "## Para que os usamos",
    "Para tratar o seu pedido: confirmá-lo, receber o pagamento, entregá-lo e falar consigo sobre ele. [Confirme aqui se usa os dados para mais alguma coisa, por exemplo novidades da loja.]",
    "",
    "## Quem tem acesso",
    "[Indique quem na loja vê os pedidos.] Os dados ficam guardados no Supabase e os e-mails são enviados através do Gmail.",
    "",
    "## Durante quanto tempo",
    "[Indique durante quanto tempo guarda os pedidos.]",
    "",
    "## Os seus direitos",
    "Pode pedir para ver, corrigir ou apagar os seus dados a qualquer momento, escrevendo para [e-mail].",
  ].join("\n"),
  sobre: [
    "A Mundo de Emblemas nasceu para que os clubes de Desbravadores, Aventureiros e Embaixadores de Cabo Verde deixem de esperar meses por pins, emblemas e insígnias.",
    "",
    "## Quem somos",
    "[Conte quem está por trás da loja, onde estão e desde quando servem os clubes.]",
    "",
    "## O que fazemos",
    "- Vendemos materiais para os clubes, em stock e em pré-venda.",
    "- Juntamos as encomendas de todos os clubes para importar em conjunto.",
    "- Enviamos para todas as ilhas.",
  ].join("\n"),
};

const PLACEHOLDER = /\[[^\]\n]{3,}\]/;

export default function PagesPanel() {
  const [pages, setPages] = useState<PagesContent>({});
  const [active, setActive] = useState<HelpPageKey>("trocas");
  const [preview, setPreview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/settings");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Não foi possível carregar.");
        return;
      }
      setPages(data.pages ?? {});
    } catch {
      setError("Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pages }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "Não foi possível guardar.");
        return;
      }
      setPages(data.pages ?? {});
      setMessage("Guardado.");
    } catch {
      setMessage("Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-center text-on-surface-variant py-10">A carregar…</p>;
  if (error) {
    return (
      <div className="text-center py-10">
        <p className="text-error mb-3">{error}</p>
        <button onClick={load} className="bg-primary text-on-primary px-4 py-2 rounded-lg font-label-md text-label-md">
          Tentar novamente
        </button>
      </div>
    );
  }

  const meta = HELP_PAGES.find((p) => p.key === active)!;
  const value = pages[active] ?? "";
  const gap = PLACEHOLDER.exec(value);

  return (
    <div className="flex flex-col gap-4 pb-24">
      <PageHeader title="Páginas" description="Textos das páginas de ajuda: envios, pagamentos, trocas, privacidade, sobre nós." />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {HELP_PAGES.map((p) => {
          const live = p.generated || Boolean(pages[p.key]);
          return (
            <button
              key={p.key}
              onClick={() => {
                setActive(p.key);
                setPreview(false);
              }}
              className={
                "px-3 py-2 rounded-full font-label-md text-label-md whitespace-nowrap flex items-center gap-1.5 " +
                (active === p.key
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container")
              }
            >
              <span className={"w-2 h-2 rounded-full " + (live ? "bg-[#25D366]" : "bg-outline")} aria-hidden />
              {p.title}
            </button>
          );
        })}
      </div>

      <section className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-headline-md text-headline-md text-on-surface">{meta.title}</h2>
            <p className="font-label-sm text-label-sm text-on-surface-variant">
              {meta.generated
                ? "Esta página já mostra os dados reais da loja. O texto aqui aparece por cima, como introdução (opcional)."
                : value
                  ? "Publicada em " + helpHref(meta.key) + " e ligada no rodapé."
                  : "Ainda não existe na loja: aparece quando guardar um texto."}
            </p>
          </div>
          <div className="flex gap-2 flex-none">
            {TEMPLATES[active] && !value && (
              <button
                type="button"
                onClick={() => setPages({ ...pages, [active]: TEMPLATES[active] })}
                className="bg-surface-container-high text-on-surface font-label-md text-label-md px-3 py-2 rounded-xl"
              >
                Usar modelo
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreview((p) => !p)}
              className="text-primary font-label-md text-label-md px-2 py-2 hover:underline"
            >
              {preview ? "Editar" : "Pré-visualizar"}
            </button>
          </div>
        </div>

        {preview ? (
          <div className="border border-outline-variant/40 rounded-xl p-4">
            {value ? <SimpleText source={value} /> : <p className="text-on-surface-variant">Sem texto.</p>}
          </div>
        ) : (
          <textarea
            value={value}
            onChange={(e) => setPages({ ...pages, [active]: e.target.value })}
            rows={16}
            placeholder={"## Um título\nUm parágrafo.\n\n- um ponto\n- outro ponto"}
            className="w-full min-h-[42px] rounded-xl border border-outline-variant bg-white px-3 py-2 text-[16px] sm:text-[14px] text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 resize-y font-mono"
          />
        )}

        {gap && (
          <p className="bg-secondary-fixed/50 rounded-lg px-3 py-2 font-label-sm text-label-sm text-on-surface">
            Ainda há texto entre [ ] por preencher — por exemplo <strong>{gap[0]}</strong>. Não é possível guardar
            até o substituir pelo que se aplica à sua loja.
          </p>
        )}
        <p className="font-label-sm text-label-sm text-on-surface-variant">
          Formatação: <code>## Título</code>, linhas começadas por <code>- </code> para listas,{" "}
          <code>**negrito**</code>. Uma linha vazia separa parágrafos. Apague todo o texto para tirar a página da loja.
        </p>
      </section>

      <div className="fixed bottom-0 right-0 left-0 lg:left-64 z-40 bg-white/95 backdrop-blur border-t border-outline-variant/50">
        <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 py-3 pb-[max(12px,env(safe-area-inset-bottom))] flex items-center justify-end gap-3">
          {message && <span className="font-label-sm text-label-sm text-on-surface-variant">{message}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="bg-primary text-on-primary font-label-md text-label-md px-5 py-2.5 rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
          >
            {saving ? "A guardar…" : "Guardar páginas"}
          </button>
        </div>
      </div>
    </div>
  );
}
