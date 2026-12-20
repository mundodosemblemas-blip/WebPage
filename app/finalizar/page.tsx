import Checkout from "./Checkout";
import { getSettingsSafe } from "@/lib/db/settings";
import { listShippingOptions } from "@/lib/db/shipping";
import type { ShippingOption } from "@/lib/types";

// The shipping options and bank details are read here, on the server, so the
// checkout form has them on first paint. Always fresh: a price change in admin
// must reach the next customer, not the one a minute later.
export const dynamic = "force-dynamic";

export default async function FinalizarPage() {
  let shippingOptions: ShippingOption[] = [];
  try {
    shippingOptions = await listShippingOptions({ activeOnly: true });
  } catch (err) {
    // Without options every island falls back to "shipping to be agreed",
    // which still lets the customer order.
    console.error("[finalizar] could not load shipping options", err);
  }
  const settings = await getSettingsSafe();

  return (
    <Checkout
      shippingOptions={shippingOptions}
      bank={settings.bank}
      pickupAddress={settings.contact.pickupAddress ?? null}
    />
  );
}
