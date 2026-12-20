import "server-only";

// The 409 sent when an order asks for more than is available. The checkout and
// order screens read `productId` and `available` to offer a one-tap fix, and
// show `message` as is.

import { NextResponse } from "next/server";
import type { InsufficientStockError } from "./db/orders";

export function insufficientStockResponse(
  err: InsufficientStockError,
  productName: string | undefined
): NextResponse {
  const name = productName ?? "um dos produtos";
  const message =
    err.available > 0
      ? "Só " + (err.available === 1 ? "resta 1 unidade" : "restam " + err.available + " unidades") +
        " de " + name + "."
      : name + " esgotou entretanto.";
  return NextResponse.json(
    { error: "insufficient", productId: err.productId, available: err.available, message },
    { status: 409 }
  );
}
