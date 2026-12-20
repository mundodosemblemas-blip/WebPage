// Parsing helpers for the admin product API, shared by create and update.

import { MAX_BADGE_LENGTH } from "./types";

// A list of ids from the request: strings only, trimmed, deduplicated. Anything
// that is not an array becomes an empty list. The database's foreign keys are
// what finally reject an id that does not exist.
export function parseIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((v): v is string => typeof v === "string").map((v) => v.trim()))
  )
    .filter(Boolean)
    .slice(0, 20);
}

// The card badge: short free text, or null to remove it.
export function parseBadge(value: unknown): string | null {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, MAX_BADGE_LENGTH) : null;
}
