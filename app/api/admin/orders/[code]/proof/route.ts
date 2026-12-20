import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { getProofPath } from "@/lib/db/orders";
import { signedProofUrl } from "@/lib/payment-proofs";

// GET /api/admin/orders/<code>/proof — a link to the customer's proof of
// transfer that works for five minutes. The file itself stays private.

type Ctx = { params: Promise<{ code: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const { code } = await params;

  try {
    const path = await getProofPath(code);
    if (!path) return NextResponse.json({ error: "Este pedido não tem comprovativo." }, { status: 404 });
    return NextResponse.json({ url: await signedProofUrl(path, 300) });
  } catch (err) {
    console.error("[api/admin/orders/code/proof] failed", err);
    return NextResponse.json({ error: "Não foi possível abrir o comprovativo." }, { status: 500 });
  }
}
