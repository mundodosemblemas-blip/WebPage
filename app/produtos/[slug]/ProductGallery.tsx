"use client";

// Product page photo viewer: the main photo large, the rest as thumbnails.
// Swipe on phones, arrows and thumbnails on desktop, arrow keys when focused.
// With a single photo it is just the image, no controls.

import { useRef, useState } from "react";
import { FALLBACK_IMAGE } from "@/lib/types";

export default function ProductGallery({
  images,
  alt,
}: {
  images: (string | null)[];
  alt: string;
}) {
  const photos = Array.from(new Set(images.filter((u): u is string => Boolean(u))));
  if (photos.length === 0) photos.push(FALLBACK_IMAGE);

  const [index, setIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const count = photos.length;
  const current = Math.min(index, count - 1);

  const go = (i: number) => setIndex(((i % count) + count) % count);

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative rounded-xl overflow-hidden bg-surface-container-low card-shadow outline-none focus-visible:ring-2 focus-visible:ring-primary"
        tabIndex={count > 1 ? 0 : -1}
        aria-roledescription={count > 1 ? "galeria" : undefined}
        aria-label={count > 1 ? alt + ", foto " + (current + 1) + " de " + count : undefined}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(current - 1);
          if (e.key === "ArrowRight") go(current + 1);
        }}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          const start = touchStartX.current;
          touchStartX.current = null;
          if (start === null || count < 2) return;
          const dx = e.changedTouches[0].clientX - start;
          if (Math.abs(dx) > 40) go(current + (dx < 0 ? 1 : -1));
        }}
      >
        <img
          key={photos[current]}
          src={photos[current]}
          alt={count > 1 ? alt + " — foto " + (current + 1) : alt}
          className="w-full aspect-square object-cover"
          onError={(e) => {
            if (e.currentTarget.src !== FALLBACK_IMAGE) e.currentTarget.src = FALLBACK_IMAGE;
          }}
        />

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(current - 1)}
              aria-label="Foto anterior"
              className="hidden sm:grid absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 place-items-center rounded-full bg-surface-container-lowest/90 text-on-surface shadow hover:bg-surface-container-lowest"
            >
              <span className="material-symbols-outlined">chevron_left</span>
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              aria-label="Foto seguinte"
              className="hidden sm:grid absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 place-items-center rounded-full bg-surface-container-lowest/90 text-on-surface shadow hover:bg-surface-container-lowest"
            >
              <span className="material-symbols-outlined">chevron_right</span>
            </button>
            <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/55 text-white font-label-sm text-label-sm">
              {current + 1}/{count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((url, i) => (
            <button
              key={url}
              type="button"
              onClick={() => go(i)}
              aria-label={"Ver foto " + (i + 1)}
              aria-current={i === current}
              className={
                "w-16 h-16 flex-none rounded-lg overflow-hidden border-2 transition-colors " +
                (i === current ? "border-primary" : "border-transparent opacity-70 hover:opacity-100")
              }
            >
              <img
                src={url}
                alt=""
                loading="lazy"
                className="w-full h-full object-cover"
                onError={(e) => {
                  if (e.currentTarget.src !== FALLBACK_IMAGE) e.currentTarget.src = FALLBACK_IMAGE;
                }}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
