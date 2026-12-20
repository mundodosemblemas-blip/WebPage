import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import {
  ALLOWED_IMAGE_TYPES,
  createImageUpload,
  removeUnreferencedImages,
} from "@/lib/storage-images";

// POST   /api/admin/uploads  { contentType }  -> a one-time signed upload URL
// DELETE /api/admin/uploads  { urls }         -> drop photos nothing uses
//
// POST never receives the file itself: the browser uploads straight to
// Supabase with the returned URL. DELETE is how the admin screen discards
// photos that were uploaded during an edit and then abandoned; it only ever
// removes files that no product references, so it cannot delete a live photo.

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  let contentType = "";
  try {
    const body = await request.json();
    contentType = String(body?.contentType ?? "");
  } catch {
    // ignore malformed body
  }

  if (!ALLOWED_IMAGE_TYPES[contentType]) {
    return NextResponse.json(
      { error: "Formato não suportado. Use JPG, PNG ou WebP." },
      { status: 400 }
    );
  }

  try {
    return NextResponse.json(await createImageUpload(contentType));
  } catch (err) {
    console.error("[api/admin/uploads] could not create upload URL", err);
    return NextResponse.json(
      { error: "Não foi possível preparar o envio da imagem." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  let urls: string[] = [];
  try {
    const body = await request.json();
    if (Array.isArray(body?.urls)) {
      urls = body.urls.filter((u: unknown): u is string => typeof u === "string");
    }
  } catch {
    // ignore malformed body
  }

  try {
    return NextResponse.json({ removed: await removeUnreferencedImages(urls.slice(0, 50)) });
  } catch (err) {
    console.error("[api/admin/uploads] cleanup failed", err);
    return NextResponse.json({ error: "Falha ao limpar imagens." }, { status: 500 });
  }
}
