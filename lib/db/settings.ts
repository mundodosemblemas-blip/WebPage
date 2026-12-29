import "server-only";

// Shop settings the admin edits from /admin: bank details for the transfer,
// contact details, the home page layout and banners, and the help pages' text. Small
// key/value rows in store_settings (migration 008).

import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "../supabase-admin";
import {
  DEFAULT_INVENTORY,
  type BankDetails,
  type BannerSlide,
  type ContactDetails,
  type HomeSettings,
  type InventorySettings,
  type PagesContent,
} from "../types";

const TABLE = "store_settings";
const KEYS = ["bank", "contact", "home", "pages", "inventory", "banners"] as const;

export interface StoreSettings {
  bank: BankDetails;
  contact: ContactDetails;
  home: HomeSettings;
  pages: PagesContent;
  inventory: InventorySettings;
  banners: BannerSlide[] | null; // null = never saved: the defaults
}

export async function getSettings(): Promise<StoreSettings> {
  const { data, error } = await supabaseAdmin().from(TABLE).select("key, value").in("key", [...KEYS]);
  if (error) throw error;
  const byKey = new Map((data as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  return {
    bank: (byKey.get("bank") as BankDetails) ?? {},
    contact: (byKey.get("contact") as ContactDetails) ?? {},
    home: (byKey.get("home") as HomeSettings) ?? {},
    pages: (byKey.get("pages") as PagesContent) ?? {},
    inventory: { ...DEFAULT_INVENTORY, ...((byKey.get("inventory") as Partial<InventorySettings>) ?? {}) },
    banners: (byKey.get("banners") as BannerSlide[] | undefined) ?? null,
  };
}

const EMPTY: StoreSettings = { bank: {}, contact: {}, home: {}, pages: {}, inventory: DEFAULT_INVENTORY, banners: null };

// For places that must still work if the settings cannot be read (emails,
// the order page): fall back to empty details rather than failing.
export async function getSettingsSafe(): Promise<StoreSettings> {
  try {
    return await getSettings();
  } catch (err) {
    console.error("[settings] could not load store settings", err);
    return EMPTY;
  }
}

// What every storefront page shows (footer, WhatsApp button, home page, help
// pages), cached like the catalog index and cleared by the same
// refreshStorefront() on save. Bank details are left out: they are read
// fresh where they are needed (checkout, the order page, emails).
export const getPublicSettings = unstable_cache(
  async (): Promise<Pick<StoreSettings, "contact" | "home" | "pages" | "banners">> => {
    const { contact, home, pages, banners } = await getSettingsSafe();
    return { contact, home, pages, banners };
  },
  ["public-settings-v2"],
  { revalidate: 60, tags: ["catalog"] }
);

// Saves the keys given; the others are left as they are.
export async function saveSettings(settings: Partial<StoreSettings>): Promise<StoreSettings> {
  const now = new Date().toISOString();
  const rows = KEYS.filter((k) => settings[k] !== undefined).map((key) => ({
    key,
    value: settings[key],
    updated_at: now,
  }));
  if (rows.length > 0) {
    const { error } = await supabaseAdmin().from(TABLE).upsert(rows, { onConflict: "key" });
    if (error) throw error;
  }
  return getSettings();
}
