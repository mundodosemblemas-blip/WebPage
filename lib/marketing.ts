// Storefront marketing copy that is not edited from admin, kept here so the
// wording can change without touching layout code. The home banner's title and
// text can be overridden in /admin → Montra; these are the defaults.

import type { BannerSlide } from "./types";

export const TAGLINE =
  "A primeira loja online de materiais de Desbravadores e Aventureiros em Cabo Verde";

export const HERO_HEADLINE = "A sua loja de pins nacional";

// The scrolling strip at the top of every shop page, until the admin writes
// their own in /admin → Montra. Only claims the shop actually keeps.
export const DEFAULT_ANNOUNCEMENTS = [
  "A primeira loja online de materiais de Desbravadores e Aventureiros em Cabo Verde",
  "Entregas e levantamentos em todas as ilhas",
  "Pagamento por transferência bancária — reserva por 5 dias",
  "O que não temos em stock pode ser adquirido por encomendas",
];

export const MAX_ANNOUNCEMENTS = 8;
export const MAX_ANNOUNCEMENT_LENGTH = 140;

// The home page slideshow until the admin saves their own in /admin → Banners.
// Pictures are 21:9 files in /public; `alt` repeats the text drawn in them.
export const DEFAULT_BANNERS: BannerSlide[] = [
  { id: "b1", image: "/B1.jpeg", alt: "Pronto para a investidura: fivelas e classes completas. Encomendas facilitadas.", href: "/produtos", active: true },
  { id: "b2", image: "/B2.jpeg", alt: "Enviamos para todas as ilhas: entrega em todo o arquipélago", href: "/ajuda/envios", active: true },
  { id: "b3", image: "/B3.jpeg", alt: "Stock local em Cabo Verde: fivelas, pins e acessórios, pronta entrega", href: "/produtos", active: true },
  { id: "b4", image: "/B4.jpeg", alt: "Nunca mais fique sem investir por falta de material", href: "/produtos", active: true },
];

export const HERO_SUBLINE =
  "Chega de esperar anos por pins e emblemas. Faça a sua encomenda e receba na sua ilha.";
