import { NextResponse } from "next/server";
import { findByCode, recordProof, verifyEditToken } from "@/lib/db/orders";
import { emailProofReceivedAfterResponse } from "@/lib/email";
import {
  PROOF_TYPES,
  createProofUpload,
  proofExists,
  proofFolder,
  removeProof,
} from "@/lib/payment-proofs";
import { isAwaitingPayment } from "@/lib/types";

// POST /api/orders/<code>/proof — the customer's proof of transfer, in two steps:
//   { token, step: "start", contentType } -> { signedUrl, path }
//        the browser then PUTs the file straight to Storage
//   { token, step: "done", path }          -> records it on the order
//
// Both need the order's key. The file never passes through this server, and
// the bucket is private. Sending a proof tells the admin by email, stops the
// order from expiring, and locks it from further customer edits.

type Ctx = { params: Promise<{ code: string }> };

export async function POST(request: Request, { params }: Ctx) {
  const { code } = await params;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  if (!(await verifyEditToken(code, String(body.token ?? "")))) {
    return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
  }

  const order = await findByCode(code);
  if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  if (!isAwaitingPayment(order)) {
    return NextResponse.json(
      { error: "Este pedido já não está à espera de pagamento." },
      { status: 409 }
    );
  }

  try {
    if (body.step === "start") {
      const contentType = String(body.contentType ?? "");
      if (!PROOF_TYPES[contentType]) {
        return NextResponse.json(
          { error: "Envie uma foto (JPG, PNG, WebP) ou um PDF." },
          { status: 400 }
        );
      }
      return NextResponse.json(await createProofUpload(order.code, contentType));
    }

    if (body.step === "done") {
      const path = String(body.path ?? "");
      // Only a file in this order's own folder, that really was uploaded.
      if (!path.startsWith(proofFolder(order.code)) || path.includes("..") || !(await proofExists(path))) {
        return NextResponse.json({ error: "O envio do ficheiro não terminou. Tente novamente." }, { status: 400 });
      }
      const saved = await recordProof(order.code, path);
      if (!saved) {
        return NextResponse.json({ error: "Este pedido já não está à espera de pagamento." }, { status: 409 });
      }
      if (saved.previousPath) await removeProof(saved.previousPath);
      emailProofReceivedAfterResponse(saved.order);
      return NextResponse.json({ order: saved.order });
    }

    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  } catch (err) {
    console.error("[api/orders/code/proof] failed", err);
    return NextResponse.json(
      { error: "Não foi possível enviar o comprovativo. Tente novamente." },
      { status: 500 }
    );
  }
}
