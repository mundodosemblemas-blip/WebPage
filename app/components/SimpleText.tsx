// Shows text written in /admin with just enough structure for a help page:
//
//   ## A heading
//   A paragraph. Lines next to each other stay one paragraph.
//
//   - a list item
//   - another
//
//   **bold** inside any line.
//
// Plain text only — nothing typed in admin is ever treated as HTML.

import { Fragment } from "react";

type Block =
  | { kind: "heading"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; lines: string[] };

function parse(source: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of source.replace(/\r\n/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
    if (lines.length === 0) continue;
    let paragraph: string[] = [];
    let list: string[] = [];
    const flush = () => {
      if (paragraph.length) blocks.push({ kind: "paragraph", lines: paragraph });
      if (list.length) blocks.push({ kind: "list", items: list });
      paragraph = [];
      list = [];
    };
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith("## ") || t.startsWith("# ")) {
        flush();
        blocks.push({ kind: "heading", text: t.replace(/^#+\s*/, "") });
      } else if (/^[-•*]\s+/.test(t)) {
        if (paragraph.length) {
          blocks.push({ kind: "paragraph", lines: paragraph });
          paragraph = [];
        }
        list.push(t.replace(/^[-•*]\s+/, ""));
      } else {
        if (list.length) {
          blocks.push({ kind: "list", items: list });
          list = [];
        }
        paragraph.push(t);
      }
    }
    flush();
  }
  return blocks;
}

// **bold** → <strong>; everything else stays literal text.
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i} className="font-semibold text-on-surface">
            {part.slice(2, -2)}
          </strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      )}
    </>
  );
}

export default function SimpleText({ source }: { source: string }) {
  return (
    <div className="flex flex-col gap-3 font-body-lg text-body-lg text-on-surface-variant">
      {parse(source).map((block, i) => {
        if (block.kind === "heading") {
          return (
            <h2 key={i} className="font-headline-md text-headline-md text-on-surface mt-3">
              <Inline text={block.text} />
            </h2>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={i} className="list-disc pl-6 flex flex-col gap-1">
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inline text={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            {block.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <Inline text={line} />
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
