"use client";

// One product in the storefront grid: image, name, price, add button.
// Every shop grid uses "large": 4 per row on a computer, 2 on a phone, with
// big text and button. "compact" remains for a denser grid, should one be
// wanted. Merchandising sits on the photo —
// the admin's badge top-left, the discount top-right, "Pré-venda" or
// "Esgotado" bottom-left — and a reduced price shows the old one struck
// through. Availability is worked out by the page (it needs the open batches)
// and passed in.

import Link from "next/link";
import {
  FALLBACK_IMAGE,
  discountPercent,
  formatCVE,
  productHref,
  wasPrice,
  type Product,
} from "@/lib/types";
import { useCart } from "@/lib/cart";
import { LOW_STOCK, maxOrderQty, type Availability } from "@/lib/catalog";

export default function ProductCard({
  product,
  availability = { kind: "untracked" },
  size = "large",
}: {
  product: Product;
  availability?: Availability;
  size?: "compact" | "large";
}) {
  const lg = size === "large";
  const tag = lg ? "px-2 py-1 rounded-md text-[12px]" : "px-1.5 py-0.5 rounded text-[10px]";
  // Written out in full: Tailwind only generates classes it can see whole.
  const at = lg
    ? { tl: "top-2.5 left-2.5", tr: "top-2.5 right-2.5", bl: "bottom-2.5 left-2.5" }
    : { tl: "top-1.5 left-1.5", tr: "top-1.5 right-1.5", bl: "bottom-1.5 left-1.5" };
  const { add, qtyOf } = useCart();
  const inCart = qtyOf(product.id);
  const was = wasPrice(product);
  const discount = discountPercent(product);
  const soldOut = availability.kind === "sold_out";
  const atLimit = inCart >= maxOrderQty(availability);

  return (
    <article className={"group relative bg-surface-container-lowest card-shadow" + (lg ? " rounded-2xl" : " rounded-lg") + " overflow-hidden flex flex-col border border-outline-variant/20 transition-shadow hover:shadow-md"}>
      <Link href={productHref(product)} className="flex flex-col flex-1">
        <div className="relative aspect-square bg-surface-container-low overflow-hidden">
          <img
            src={product.image || FALLBACK_IMAGE}
            alt={product.name}
            loading="lazy"
            onError={(e) => {
              if (e.currentTarget.src !== FALLBACK_IMAGE)
                e.currentTarget.src = FALLBACK_IMAGE;
            }}
            className={
              "w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 " +
              (soldOut ? "grayscale opacity-60" : "")
            }
          />
          {(soldOut || availability.kind === "preorder") && (
            <span
              className={
                "absolute " + at.bl + " font-label-sm leading-tight shadow-sm " + tag + " " +
                (soldOut
                  ? "bg-inverse-surface text-inverse-on-surface"
                  : "bg-secondary-container text-on-secondary-container")
              }
            >
              {soldOut ? "Esgotado" : "Pré-venda"}
            </span>
          )}
          {product.badge && (
            <span className={"absolute " + at.tl + " max-w-[75%] truncate bg-primary text-on-primary font-label-sm leading-tight shadow-sm " + tag}>
              {product.badge}
            </span>
          )}
          {discount !== null && (
            <span className={"absolute " + at.tr + " bg-tertiary-container text-on-tertiary-container font-label-sm leading-tight shadow-sm " + tag}>
              -{discount}%
            </span>
          )}
        </div>

        <div className={(lg ? "px-3.5 pt-3 gap-1" : "px-2 pt-2 gap-0.5") + " flex flex-col flex-1"}>
          <h2 className={(lg ? "text-[15px] sm:text-[16px] font-bold" : "font-label-md text-label-md") + " text-on-surface leading-snug line-clamp-2"}>
            {product.name}
          </h2>
          <div className="mt-auto flex flex-wrap items-baseline gap-x-1.5">
            <span className={(lg ? "text-[17px] sm:text-[18px] font-extrabold" : "font-label-md text-label-md") + " text-primary"}>
              {formatCVE(product.price)}
            </span>
            {was !== null && (
              <s className={(lg ? "text-[13px]" : "text-[10px]") + " font-label-sm text-on-surface-variant"}>
                {formatCVE(was)}
              </s>
            )}
          </div>
          {availability.kind === "in_stock" && availability.qty <= LOW_STOCK && (
            <span className={(lg ? "text-[12px]" : "text-[10px]") + " font-label-sm text-tertiary"}>
              {availability.qty === 1 ? "Última unidade" : "Últimas " + availability.qty}
            </span>
          )}
        </div>
      </Link>

      <div className={lg ? "p-3.5 pt-3" : "p-2 pt-1.5"}>
        <button
          onClick={() => add(product)}
          disabled={soldOut || atLimit}
          aria-label={
            soldOut ? product.name + " esgotado" : "Adicionar " + product.name + " ao carrinho"
          }
          className={
            "w-full flex items-center justify-center gap-1.5 bg-secondary-container text-on-secondary-container hover:bg-secondary-fixed-dim transition-colors active:scale-95 disabled:opacity-50 disabled:active:scale-100 disabled:hover:bg-secondary-container " +
            (lg ? "py-2.5 rounded-xl text-[14px] font-bold" : "py-1.5 rounded-lg font-label-sm text-label-sm")
          }
        >
          <span className={"material-symbols-outlined " + (lg ? "text-[20px]" : "text-[15px]")}>
            {soldOut ? "block" : inCart > 0 ? "check" : "add_shopping_cart"}
          </span>
          {soldOut ? "Esgotado" : inCart > 0 ? inCart : "Juntar"}
        </button>
      </div>
    </article>
  );
}
