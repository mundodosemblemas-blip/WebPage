"use client";

// The scrolling messages in the blue strip at the top of the shop. The
// messages are edited in /admin → Montra; the root layout reads them once and
// hands them down through SiteMessages, so every page shows the same strip.
//
// Behaviour worth knowing:
//   - it scrolls continuously, at a reading pace that does not depend on how
//     many messages there are (the duration grows with the text);
//   - it pauses while hovered or focused, so nobody loses a sentence halfway;
//   - with "reduce motion" turned on, it does not move: the messages change
//     one at a time instead;
//   - a single short message simply sits still.

import { createContext, useContext, useEffect, useState } from "react";

const MessagesContext = createContext<string[]>([]);

export function SiteMessages({ messages, children }: { messages: string[]; children: React.ReactNode }) {
  return <MessagesContext.Provider value={messages}>{children}</MessagesContext.Provider>;
}

// Roughly 7 characters a second: easy to read on a phone.
const SECONDS_PER_CHAR = 0.14;

export default function Ticker({ className = "" }: { className?: string }) {
  const messages = useContext(MessagesContext).filter(Boolean);
  const [reduced, setReduced] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Reduced motion: change message every 5 seconds instead of scrolling.
  useEffect(() => {
    if (!reduced || messages.length < 2) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % messages.length), 5000);
    return () => clearInterval(id);
  }, [reduced, messages.length]);

  if (messages.length === 0) return null;

  if (reduced || (messages.length === 1 && messages[0].length < 60)) {
    return (
      <p className={"truncate " + className} aria-live="polite">
        {messages[reduced ? index % messages.length : 0]}
      </p>
    );
  }

  const chars = messages.reduce((n, m) => n + m.length, 0) + messages.length * 6;
  const duration = Math.max(12, chars * SECONDS_PER_CHAR);

  // The run of messages twice in a row: when the first copy has scrolled out,
  // the second is exactly where the first began, so the loop has no seam.
  const run = (copy: number) => (
    <span className="flex flex-none items-center" aria-hidden={copy === 1 ? true : undefined}>
      {messages.map((m, i) => (
        <span key={copy + "-" + i} className="flex items-center whitespace-nowrap">
          <span>{m}</span>
          <span className="mx-5 opacity-60" aria-hidden>
            ✦
          </span>
        </span>
      ))}
    </span>
  );

  return (
    <div className={"ticker relative overflow-hidden min-w-0 " + className} tabIndex={0} aria-label="Mensagens da loja">
      <div className="ticker-track flex w-max" style={{ animationDuration: duration + "s" }}>
        {run(0)}
        {run(1)}
      </div>
    </div>
  );
}
