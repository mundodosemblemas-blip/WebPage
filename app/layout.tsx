import type { Metadata, Viewport } from "next";
import "./globals.css";
import WhatsAppButton from "./components/WhatsAppButton";
import { SiteMessages } from "./components/Ticker";
import { DEFAULT_ANNOUNCEMENTS } from "@/lib/marketing";
import { CartProvider } from "@/lib/cart";
import { getPublicSettings } from "@/lib/db/settings";
import { whatsappHref } from "@/lib/types";
import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_SIZE,
} from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — Aventureiros`,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "pins",
    "emblemas",
    "Aventureiros",
    "Desbravadores",
    "Cabo Verde",
    "clubes",
    "pré-encomenda",
    "Mundo de Emblemas",
  ],
  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "pt_PT",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: `${SITE_NAME} — Aventureiros`,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: SITE_OG_IMAGE,
        width: SITE_OG_IMAGE_SIZE,
        height: SITE_OG_IMAGE_SIZE,
        alt: `${SITE_NAME} — logótipo`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — Aventureiros`,
    description: SITE_DESCRIPTION,
    images: [SITE_OG_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#002D72",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The WhatsApp button appears once the admin has set a number (Loja tab).
  let whatsapp: string | null = null;
  // The scrolling messages at the top of every shop page (/admin → Montra).
  let announcements = DEFAULT_ANNOUNCEMENTS;
  try {
    const { contact, home } = await getPublicSettings();
    if (home.announcements) announcements = home.announcements;
    whatsapp = whatsappHref(contact.whatsapp, "Olá! Tenho uma pergunta sobre a loja.");
  } catch {
    // No button rather than no page.
  }

  return (
    <html lang="pt-PT">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {/* The cart lives above every page so it survives navigation. */}
        <CartProvider>
          <SiteMessages messages={announcements}>
            <div className="app-shell">{children}</div>
            {whatsapp && <WhatsAppButton href={whatsapp} />}
          </SiteMessages>
        </CartProvider>
      </body>
    </html>
  );
}
