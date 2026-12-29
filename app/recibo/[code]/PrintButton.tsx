"use client";

// The browser's print dialog also offers "Save as PDF", on computers and phones.
export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 rounded-xl bg-primary text-on-primary px-4 py-3 font-semibold text-[14px] active:scale-[0.98] transition"
    >
      <span className="material-symbols-outlined text-[20px]" aria-hidden>
        print
      </span>
      Imprimir ou guardar em PDF
    </button>
  );
}
