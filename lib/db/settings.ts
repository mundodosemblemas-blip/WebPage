import "server-only";

// Shop settings the admin edits from /admin → Loja: bank details for the
// transfer, and contact details. Small key/value rows (migration 008).

import { supabaseAdmin } from "../supabase-admin";
import type { BankDetails, ContactDetails } from "../types";

const TABLE = "store_settings";

export interface StoreSettings {
  bank: BankDetails;
  contact: ContactDetails;
}

export async function getSettings(): Promise<StoreSettings> {
  const { data, error } = await supabaseAdmin().from(TABLE).select("key, value").in("key", ["bank", "contact"]);
  if (error) throw error;
  const byKey = new Map((data as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  return {
    bank: (byKey.get("bank") as BankDetails) ?? {},
    contact: (byKey.get("contact") as ContactDetails) ?? {},
  };
}

// For places that must still work if the settings cannot be read (emails,
// the order page): fall back to empty details rather than failing.
export async function getSettingsSafe(): Promise<StoreSettings> {
  try {
    return await getSettings();
  } catch (err) {
    console.error("[settings] could not load store settings", err);
    return { bank: {}, contact: {} };
  }
}

export async function saveSettings(settings: StoreSettings): Promise<StoreSettings> {
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin()
    .from(TABLE)
    .upsert(
      [
        { key: "bank", value: settings.bank, updated_at: now },
        { key: "contact", value: settings.contact, updated_at: now },
      ],
      { onConflict: "key" }
    );
  if (error) throw error;
  return getSettings();
}
