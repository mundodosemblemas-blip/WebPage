"use client";

// "Fecha em 3 dias e 4 h" for a pre-sale deadline, ticking every minute.
//
// The server and the browser can disagree on the current time, so the first
// render (on both) shows the fixed closing date, and the live countdown takes
// over only once the page is running in the browser — no hydration mismatch.

import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/types";

function remaining(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days >= 2) return days + " dias" + (hours ? " e " + hours + " h" : "");
  if (days === 1) return "1 dia" + (hours ? " e " + hours + " h" : "");
  if (hours >= 1) return hours + " h" + (mins ? " " + mins + " min" : "");
  return Math.max(1, mins) + " min";
}

export default function Countdown({
  to,
  prefix = "Fecha em",
  closedText = "Fechada",
}: {
  to: string; // ISO
  prefix?: string;
  closedText?: string;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const end = new Date(to).getTime();
  if (now === null) {
    return <time dateTime={to}>Até {formatDateTime(to)}</time>;
  }
  if (now >= end) return <span>{closedText}</span>;
  return (
    <time dateTime={to} title={formatDateTime(to)}>
      {prefix} {remaining(end - now)}
    </time>
  );
}
