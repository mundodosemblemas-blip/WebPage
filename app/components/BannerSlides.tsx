"use client";

// The slideshow at the top of the home page. The slides are
// managed in /admin → Banners. Their text is part of each picture, so they are
// meant to be 21:9; anything else is cropped to it.
//
// It is a plain scrolling row with snap points, so swiping works by itself.
// It moves on every few seconds, except while hovered or focused, once
// paused, or with "reduce motion" turned on.

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { BannerSlide } from "@/lib/types";

const SECONDS_PER_SLIDE = 6;

export default function BannerSlides({ slides }: { slides: BannerSlide[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false); // pointer or keyboard focus is on it
  const [reduced, setReduced] = useState(true); // until we know, stay still

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  function goTo(i: number) {
    const el = track.current;
    if (!el) return;
    const target = (i + slides.length) % slides.length;
    el.scrollTo({ left: target * el.clientWidth, behavior: reduced ? "auto" : "smooth" });
  }

  // Restarts on every change of slide, so a slide just swiped to gets its full
  // time on screen.
  useEffect(() => {
    if (paused || held || reduced || slides.length < 2) return;
    const id = setTimeout(() => goTo(index + 1), SECONDS_PER_SLIDE * 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, paused, held, reduced, slides.length]);

  if (slides.length === 0) return null;
  const arrow =
    "hidden sm:grid absolute top-1/2 -translate-y-1/2 w-11 h-11 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60";

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Destaques da loja"
      className="max-w-5xl mx-auto w-full sm:px-margin-mobile sm:pt-4 sm:pb-4"
      onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={(e) => e.target.matches(":focus-visible") && setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className="relative overflow-hidden sm:rounded-xl bg-primary">
        <div
          ref={track}
          onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          className="flex overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((s, i) => {
            const props = {
              "aria-hidden": i === index ? undefined : true,
              className: "relative flex-none w-full aspect-[21/9] snap-start snap-always",
            };
            // Uploads are already resized to web size; files in /public are not.
            const picture = (
              <Image
                src={s.image}
                alt={s.alt}
                fill
                priority={i === 0}
                unoptimized={!s.image.startsWith("/")}
                sizes="(max-width: 1024px) 100vw, 992px"
                className="object-cover"
              />
            );
            return s.href ? (
              <Link key={s.id} href={s.href} tabIndex={i === index ? undefined : -1} {...props}>
                {picture}
              </Link>
            ) : (
              <div key={s.id} {...props}>
                {picture}
              </div>
            );
          })}
        </div>

        {slides.length > 1 && (
          <>
            <button type="button" aria-label="Imagem anterior" onClick={() => goTo(index - 1)} className={arrow + " left-3"}>
              <span className="material-symbols-outlined" aria-hidden>chevron_left</span>
            </button>
            <button type="button" aria-label="Imagem seguinte" onClick={() => goTo(index + 1)} className={arrow + " right-3"}>
              <span className="material-symbols-outlined" aria-hidden>chevron_right</span>
            </button>
          </>
        )}
      </div>

      {slides.length > 1 && (
        <div className="flex justify-center items-center">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={"Imagem " + (i + 1) + " de " + slides.length}
              aria-current={i === index ? "true" : undefined}
              onClick={() => goTo(i)}
              className="h-9 px-1.5 grid place-items-center"
            >
              <span className={"block h-2 rounded-full transition-all " + (i === index ? "w-6 bg-primary" : "w-2 bg-outline")} />
            </button>
          ))}
          {!reduced && (
            <button
              type="button"
              aria-label={paused ? "Retomar a passagem automática" : "Parar a passagem automática"}
              onClick={() => setPaused(!paused)}
              className="w-9 h-9 grid place-items-center text-on-surface-variant"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden>{paused ? "play_arrow" : "pause"}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
