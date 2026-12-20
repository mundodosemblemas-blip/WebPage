"use client";

// Shop settings: where customers send the money, how to reach the shop, and
// what delivery costs on each island. Saved together with one button.
//
// Shipping: each island can have any number of options (home delivery, pickup
// points…). An island with no active option still takes orders, with shipping
// "a combinar" — set the price on the order afterwards. A blank price on an
// option also means "a combinar"; 0 means free.

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "./ui";
import {
  ISLANDS,
  type BankDetails,
  type ContactDetails,
  type ShippingOption,
} from "@/lib/types";

type OptionDraft = {
  key: string; // React key; equals id for saved options
  id?: string;
  island: string;
  method: "delivery" | "pickup";
  label: string;
  price: string; // "" = a combinar
  note: string;
  active: boolean;
};

function toDraft(o: ShippingOption): OptionDraft {
  return {
    key: o.id,
    id: o.id,
    island: o.island,
    method: o.method,
    label: o.label,
    price: o.price === null ? "" : String(o.price),
    note: o.note ?? "",
    active: o.active,
  };
}

let newKey = 0;

export default function SettingsPanel() {
  const [bank, setBank] = useState<BankDetails>({});
  const [contact, setContact] = useState<ContactDetails>({});
  const [options, setOptions] = useState<OptionDraft[]>([]);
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
        setError(data.error ?? "Não foi possível carregar as definições.");
        return;
      }
      setBank(data.bank ?? {});
      setContact(data.contact ?? {});
      setOptions((data.shipping as ShippingOption[]).map(toDraft));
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
        body: JSON.stringify({
          bank,
          contact,
          shipping: options.map((o) => ({
            id: o.id,
            island: o.island,
            method: o.method,
            label: o.label,
            price: o.price.trim() === "" ? null : Number(o.price),
            note: o.note,
            active: o.active,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "Não foi possível guardar.");
        return;
      }
      setBank(data.bank ?? {});
      setContact(data.contact ?? {});
      setOptions((data.shipping as ShippingOption[]).map(toDraft));
      setMessage("Guardado.");
    } catch {
      setMessage("Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  function addOption(island: string, method: "delivery" | "pickup") {
    setOptions((list) => [
      ...list,
      {
        key: "new-" + newKey++,
        island,
        method,
        label: method === "pickup" ? "Levantar no ponto de recolha" : "Entrega ao domicílio",
        price: "",
        note: "",
        active: true,
      },
    ]);
  }

  function update(key: string, patch: Partial<OptionDraft>) {
    setOptions((list) => list.map((o) => (o.key === key ? { ...o, ...patch } : o)));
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

  return (
    <div className="flex flex-col gap-5 pb-24">
      <PageHeader title="Definições" description="Dados bancários, contactos e preços de entrega por ilha." />
      <Card title="Dados para transferência" hint="Aparecem ao cliente depois de enviar o pedido, na página do pedido e nos e-mails. Sem NIB nem IBAN, o cliente é avisado de que vai receber os dados por e-mail.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Banco" value={bank.bankName} onChange={(v) => setBank({ ...bank, bankName: v })} placeholder="BCA, Caixa Económica…" />
          <Input label="Titular da conta" value={bank.holder} onChange={(v) => setBank({ ...bank, holder: v })} />
          <Input label="NIB" value={bank.nib} onChange={(v) => setBank({ ...bank, nib: v })} />
          <Input label="IBAN" value={bank.iban} onChange={(v) => setBank({ ...bank, iban: v })} placeholder="CV64 …" />
          <Input label="SWIFT / BIC (opcional)" value={bank.swift} onChange={(v) => setBank({ ...bank, swift: v })} />
        </div>
        <Input
          label="Instruções extra (opcional)"
          value={bank.instructions}
          onChange={(v) => setBank({ ...bank, instructions: v })}
          placeholder="Também aceitamos depósito em qualquer balcão…"
          multiline
        />
      </Card>

      <Card title="Contacto" hint="O WhatsApp aparece como botão em todas as páginas da loja e no rodapé.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="WhatsApp" value={contact.whatsapp} onChange={(v) => setContact({ ...contact, whatsapp: v })} placeholder="+238 991 23 45" />
          <Input label="E-mail" value={contact.email} onChange={(v) => setContact({ ...contact, email: v })} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Instagram (link)" value={contact.instagram} onChange={(v) => setContact({ ...contact, instagram: v })} placeholder="https://instagram.com/…" />
          <Input label="Facebook (link)" value={contact.facebook} onChange={(v) => setContact({ ...contact, facebook: v })} placeholder="https://facebook.com/…" />
          <Input label="Nome legal (rodapé)" value={contact.legalName} onChange={(v) => setContact({ ...contact, legalName: v })} placeholder="Mundo de Emblemas" />
          <Input label="NIF (rodapé, opcional)" value={contact.nif} onChange={(v) => setContact({ ...contact, nif: v })} />
        </div>
        <Input
          label="Morada para levantamentos"
          value={contact.pickupAddress}
          onChange={(v) => setContact({ ...contact, pickupAddress: v })}
          placeholder="Praia, Plateau — Rua …"
          multiline
        />
      </Card>

      <Card
        title="Entregas por ilha"
        hint="Preço vazio = a combinar com o cliente. 0 = grátis. Uma ilha sem opções ativas aceita pedidos com portes a combinar."
      >
        <div className="flex flex-col divide-y divide-outline-variant/30">
          {ISLANDS.map((island) => {
            const list = options.filter((o) => o.island === island);
            return (
              <div key={island} className="py-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label-md text-label-md text-on-surface">{island}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => addOption(island, "delivery")}
                      className="flex items-center gap-1 text-primary font-label-sm text-label-sm px-2 py-1 rounded-lg hover:bg-surface-container-low"
                    >
                      <span className="material-symbols-outlined text-[16px]">local_shipping</span>
                      + entrega
                    </button>
                    <button
                      type="button"
                      onClick={() => addOption(island, "pickup")}
                      className="flex items-center gap-1 text-primary font-label-sm text-label-sm px-2 py-1 rounded-lg hover:bg-surface-container-low"
                    >
                      <span className="material-symbols-outlined text-[16px]">storefront</span>
                      + levantamento
                    </button>
                  </div>
                </div>
                {list.length === 0 && (
                  <p className="font-label-sm text-label-sm text-on-surface-variant">Sem opções — portes a combinar.</p>
                )}
                {list.map((o) => (
                  <div
                    key={o.key}
                    className={"grid grid-cols-[1fr_6rem_auto] sm:grid-cols-[1fr_7rem_10rem_auto] gap-2 items-center " + (o.active ? "" : "opacity-60")}
                  >
                    <input
                      value={o.label}
                      onChange={(e) => update(o.key, { label: e.target.value })}
                      aria-label="Nome da opção"
                      className={inputCls}
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={o.price}
                      onChange={(e) => update(o.key, { price: e.target.value })}
                      placeholder="a combinar"
                      aria-label="Preço (CVE)"
                      className={inputCls}
                    />
                    <input
                      value={o.note}
                      onChange={(e) => update(o.key, { note: e.target.value })}
                      placeholder="nota: 2–4 dias"
                      aria-label="Nota"
                      className={inputCls + " hidden sm:block"}
                    />
                    <div className="flex">
                      <button
                        type="button"
                        onClick={() => update(o.key, { active: !o.active })}
                        title={o.active ? "Desativar" : "Ativar"}
                        aria-label={o.active ? "Desativar" : "Ativar"}
                        className="w-8 h-8 grid place-items-center rounded-full hover:bg-surface-container-low text-on-surface-variant"
                      >
                        <span className="material-symbols-outlined text-[18px]">{o.active ? "visibility" : "visibility_off"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setOptions((l) => l.filter((x) => x.key !== o.key))}
                        title="Remover"
                        aria-label="Remover"
                        className="w-8 h-8 grid place-items-center rounded-full hover:bg-error-container/40 text-error"
                      >
                        <span className="material-symbols-outlined text-[18px]">close</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="fixed bottom-0 right-0 left-0 lg:left-64 z-40 bg-white/95 backdrop-blur border-t border-outline-variant/50">
        <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 py-3 pb-[max(12px,env(safe-area-inset-bottom))] flex items-center justify-end gap-3">
          {message && <span className="font-label-sm text-label-sm text-on-surface-variant">{message}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="bg-primary text-on-primary font-label-md text-label-md px-5 py-2.5 rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
          >
            {saving ? "A guardar…" : "Guardar definições"}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full min-h-[42px] rounded-xl border border-outline-variant bg-white px-3 py-2 text-[16px] sm:text-[14px] text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
      <div>
        <h2 className="font-headline-md text-headline-md text-on-surface">{title}</h2>
        {hint && <p className="font-label-sm text-label-sm text-on-surface-variant mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Input({
  label,
  value,
  onChange,
  placeholder,
  multiline,
}: {
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-label-md text-label-md text-on-surface">{label}</span>
      {multiline ? (
        <textarea
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={2}
          className={inputCls + " resize-y"}
        />
      ) : (
        <input value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={inputCls} />
      )}
    </label>
  );
}
