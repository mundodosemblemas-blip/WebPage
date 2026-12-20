import "server-only";

// Cancels orders whose payment window has passed unpaid, gives their stock
// back, and emails each customer. Must be called inside a request (it queues
// the emails to send after the response).
//
// It runs from three places, so stock is freed promptly even though Vercel's
// free plan only allows a daily cron: the daily cron itself, every new order
// (so a shopper is never refused stock that is only held by an expired
// order), and the admin order list.

import { refreshStorefront } from "./db/catalog-index";
import { expireUnpaidOrders } from "./db/orders";
import { emailOrderAfterResponse } from "./email";

export async function expireOverdueOrders(): Promise<string[]> {
  try {
    const expired = await expireUnpaidOrders();
    for (const order of expired) emailOrderAfterResponse(order, "expired");
    if (expired.length > 0) refreshStorefront();
    return expired.map((o) => o.code);
  } catch (err) {
    // Housekeeping: never let it fail the request it rides along with.
    console.error("[expire-orders] failed", err);
    return [];
  }
}
