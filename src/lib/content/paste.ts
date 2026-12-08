import type { TiptapMark, TiptapNode } from "@/lib/db/types";

/**
 * Auto-formatting for articles pasted into the editor.
 *
 * Plain text (from Notepad, WhatsApp, ChatGPT, Messenger…) becomes structured
 * blocks: paragraphs, headings, bullet/numbered lists and quotes, with
 * **bold** / *italic* and bare links. HTML (from Word, Google Docs, websites)
 * is stripped of inline styles and fonts so only the structure survives.
 */

const BULLET = /^\s*(?:[-*•▪◦●–]|•)\s+(.*)$/;
// 1. 1) ১. ১) (Bangla digits too)
const NUMBERED = /^\s*[\d০-৯]{1,3}[.)]\s+(.*)$/;
const HEADING_MD = /^\s*(#{1,6})\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const URL = /(https?:\/\/[^\s<>"')]+[^\s<>"').,!?;:])/g;

function inline(text: string): TiptapNode[] {
  const out: TiptapNode[] = [];
  // **bold**, __bold__, *italic*, _italic_
  const re = /(\*\*|__)(.+?)\1|(?<![\w*])([*_])(?!\s)(.+?)(?<!\s)\3(?![\w*])/g;
  let last = 0;
  const push = (t: string, marks?: TiptapMark[]) => {
    if (!t) return;
    // split out links inside each run
    let i = 0;
    for (const m of t.matchAll(URL)) {
      const at = m.index ?? 0;
      if (at > i) out.push(node(t.slice(i, at), marks));
      out.push(node(m[0], [...(marks ?? []), { type: "link", attrs: { href: m[0] } }]));
      i = at + m[0].length;
    }
    if (i < t.length) out.push(node(t.slice(i), marks));
  };
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    push(text.slice(last, at));
    if (m[2] !== undefined) push(m[2], [{ type: "bold" }]);
    else push(m[4], [{ type: "italic" }]);
    last = at + m[0].length;
  }
  push(text.slice(last));
  return out;
}

function node(text: string, marks?: TiptapMark[]): TiptapNode {
  return marks?.length ? { type: "text", text, marks } : { type: "text", text };
}

function para(text: string): TiptapNode {
  const content = inline(text);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

const SENTENCE_END = /[.!?।…:;"”’)]\s*$/;

/** Short line with no sentence ending: a heading or list item, not prose. */
function isShortLine(t: string): boolean {
  const s = t.trim();
  return s.length > 0 && s.length <= 90 && s.split(/\s+/).length <= 10 && !/[.!?।,;]$/.test(s) && !/^https?:\/\//.test(s);
}

function plain(n: TiptapNode): string {
  return (n.content ?? []).map((c) => c.text ?? (c.type === "hardBreak" ? " " : "")).join("");
}

/** Slice a run of inline nodes by character offsets, keeping marks. */
function sliceInline(nodes: TiptapNode[], start: number, end: number): TiptapNode[] {
  const out: TiptapNode[] = [];
  let pos = 0;
  for (const n of nodes) {
    const t = n.text ?? (n.type === "hardBreak" ? " " : "");
    const a = Math.max(start, pos);
    const b = Math.min(end, pos + t.length);
    if (b > a) out.push(n.text !== undefined ? { ...n, text: t.slice(a - pos, b - pos) } : { type: "text", text: " " });
    pos += t.length;
  }
  // trim edges
  if (out[0]?.text) out[0] = { ...out[0], text: out[0].text.replace(/^\s+/, "") };
  const l = out.length - 1;
  if (out[l]?.text) out[l] = { ...out[l], text: out[l].text.replace(/\s+$/, "") };
  return out.filter((n) => n.text !== "");
}

const WORDS_PER_PARA = 70;

/** Break a wall of text into paragraphs of a few sentences each. */
function splitLongParagraph(n: TiptapNode): TiptapNode[] {
  const text = plain(n);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words <= WORDS_PER_PARA * 1.6) return [n];
  // Sentence ends: . ! ? । followed by space (not after a single capital like "U.S." or "Mr.")
  const ends: number[] = [];
  const re = /(?<!(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No|Prof|Gen|Lt|Col|Capt|[A-Z]))[.!?।]["”’)]*\s+(?=["“‘(]?[A-Z০-৯ঀ-৿0-9])/g;
  for (const m of text.matchAll(re)) ends.push((m.index ?? 0) + m[0].length);
  if (!ends.length) return [n];
  const out: TiptapNode[] = [];
  let start = 0;
  let lastStart = 0;
  let count = 0;
  let sentences = 0;
  let prev = 0;
  for (const e of ends) {
    count += text.slice(prev, e).split(/\s+/).filter(Boolean).length;
    sentences++;
    prev = e;
    if (count >= WORDS_PER_PARA || (sentences >= 4 && count >= 40)) {
      out.push({ type: "paragraph", content: sliceInline(n.content ?? [], start, e) });
      lastStart = start;
      start = e;
      count = 0;
      sentences = 0;
    }
  }
  if (start < text.length) {
    // fold a tiny tail into the previous paragraph
    if (out.length && text.slice(start).split(/\s+/).filter(Boolean).length < 15) {
      out[out.length - 1] = { type: "paragraph", content: sliceInline(n.content ?? [], lastStart, text.length) };
    } else out.push({ type: "paragraph", content: sliceInline(n.content ?? [], start, text.length) });
  }
  return out.filter((p) => p.content?.length);
}

/**
 * Find structure in text that has no markers at all:
 * - 3+ short lines in a row → bullet list
 * - a short line on its own before prose → sub-heading
 * - a very long paragraph → several paragraphs
 */
function detectStructure(blocks: TiptapNode[]): TiptapNode[] {
  const out: TiptapNode[] = [];
  const isPara = (n?: TiptapNode) => n?.type === "paragraph" && !!n.content?.length;
  const short = (n?: TiptapNode) => isPara(n) && isShortLine(plain(n!));
  for (let i = 0; i < blocks.length; i++) {
    const n = blocks[i];
    if (short(n)) {
      let j = i;
      while (short(blocks[j])) j++;
      const run = j - i;
      if (run >= 3) {
        // a run right after a line ending in ":" or a heading is a list; keep the first as heading if the rest follow it
        const items = blocks.slice(i, j);
        out.push({ type: "bulletList", content: items.map((p) => ({ type: "listItem", content: [p] })) });
        i = j - 1;
        continue;
      }
      // first block of the article stays as-is (title/lead); otherwise heading if prose follows
      const next = blocks[i + 1];
      if (i > 0 && run === 1 && ((isPara(next) && !short(next)) || next?.type === "bulletList" || next?.type === "orderedList")) {
        out.push({ type: "heading", attrs: { level: 2 }, content: (n.content ?? []).map((c) => ({ ...c, marks: c.marks?.filter((m) => m.type !== "bold") })) });
        continue;
      }
    }
    if (isPara(n)) out.push(...splitLongParagraph(n));
    else out.push(n);
  }
  return out;
}

export function plainTextToNodes(text: string): TiptapNode[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/ /g, " ").split("\n");
  const blocks: TiptapNode[] = [];
  // Did the source separate paragraphs with blank lines? If not, every line is a paragraph.
  const usesBlankLines = /\n\s*\n/.test(text.trim());
  let buf: string[] = [];
  let list: { type: "bulletList" | "orderedList"; items: TiptapNode[] } | null = null;
  let quote: string[] = [];

  const flushPara = () => {
    if (buf.length) blocks.push(para(buf.join(" ").replace(/\s+/g, " ").trim()));
    buf = [];
  };
  const flushList = () => {
    if (list) blocks.push({ type: list.type, content: list.items });
    list = null;
  };
  const flushQuote = () => {
    if (quote.length) blocks.push({ type: "blockquote", content: [para(quote.join(" ").trim())] });
    quote = [];
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    const blank = line.trim() === "";
    if (blank) return flushAll();

    let m: RegExpMatchArray | null;
    if (RULE.test(line)) {
      flushAll();
      blocks.push({ type: "horizontalRule" });
    } else if ((m = line.match(HEADING_MD))) {
      flushAll();
      blocks.push({ type: "heading", attrs: { level: m[1].length <= 2 ? 2 : 3 }, content: inline(m[2].replace(/^\*\*(.*)\*\*$/, "$1").trim()) });
    } else if ((m = line.match(BULLET)) || (m = line.match(NUMBERED))) {
      const type = BULLET.test(line) ? "bulletList" : "orderedList";
      flushPara();
      flushQuote();
      if (list && list.type !== type) flushList();
      list ??= { type, items: [] };
      list.items.push({ type: "listItem", content: [para(m[1].trim())] });
    } else if ((m = line.match(QUOTE))) {
      flushPara();
      flushList();
      quote.push(m[1]);
    } else {
      flushList();
      flushQuote();
      const prevBlank = i === 0 || lines[i - 1].trim() === "";
      const nextBlank = i === lines.length - 1 || lines[i + 1].trim() === "";
      const boldLine = line.trim().match(/^\*\*(.+)\*\*$/);
      if (boldLine && prevBlank && nextBlank && boldLine[1].length <= 90) {
        flushPara();
        blocks.push({ type: "heading", attrs: { level: 2 }, content: inline(boldLine[1].trim()) });
      } else if (usesBlankLines) {
        // Join soft-wrapped lines, but not a line that already ended a sentence or reads like a short item.
        const prev = buf[buf.length - 1];
        if (prev && (SENTENCE_END.test(prev) || isShortLine(prev) || isShortLine(line))) flushPara();
        buf.push(line.trim());
      } else {
        flushPara();
        blocks.push(para(line.trim()));
      }
    }
  });
  flushAll();
  return detectStructure(blocks);
}

/** Does pasted HTML carry real structure worth keeping (paragraphs, headings, lists)? */
export function htmlHasStructure(html: string): boolean {
  const blocks = html.match(/<(p|h[1-6]|li|blockquote)[\s>]/gi)?.length ?? 0;
  return blocks >= 2 || /<(h[1-6]|ul|ol)[\s>]/i.test(html);
}

/** Strip styling noise from pasted HTML; keep only structure, emphasis and links. */
export function cleanPastedHtml(html: string): string {
  return (
    html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(style|script|meta|link|title|xml|o:p)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<(meta|link|o:p)[^>]*\/?>/gi, "")
      // Google Docs wraps everything in <b style="font-weight:normal">
      .replace(/<b[^>]*font-weight:\s*normal[^>]*>([\s\S]*?)<\/b>/gi, "$1")
      // bold/italic expressed as spans → real tags
      .replace(/<span[^>]*font-weight:\s*(?:bold|[6-9]00)[^>]*>([\s\S]*?)<\/span>/gi, "<strong>$1</strong>")
      .replace(/<span[^>]*font-style:\s*italic[^>]*>([\s\S]*?)<\/span>/gi, "<em>$1</em>")
      .replace(/<\/?(span|font|div|section|article|header|footer|figure|table|tbody|thead|tr|td|th)[^>]*>/gi, "")
      // heading levels the editor supports
      .replace(/<(\/?)h1([\s>])/gi, "<$1h2$2")
      .replace(/<(\/?)h[4-6]([\s>])/gi, "<$1h3$2")
      // drop style/class/id attributes
      .replace(/\s(style|class|id|dir|lang|data-[\w-]+|align|face|size|color)="[^"]*"/gi, "")
      .replace(/<p>\s*(?:&nbsp;| |<br\s*\/?>)?\s*<\/p>/gi, "")
  );
}

const TEXT_BLOCKS = new Set(["paragraph", "heading", "bulletList", "orderedList", "blockquote", "horizontalRule"]);

function inlineToMd(nodes: TiptapNode[] | undefined): string {
  return (nodes ?? [])
    .map((n) => {
      if (n.type === "hardBreak") return "\n";
      let t = n.text ?? "";
      const has = (m: string) => n.marks?.some((k) => k.type === m);
      const link = n.marks?.find((k) => k.type === "link")?.attrs?.href;
      if (typeof link === "string" && link !== t) t = `${t} (${link})`;
      if (has("bold") && t.trim()) t = `**${t}**`;
      if (has("italic") && t.trim()) t = `*${t}*`;
      return t;
    })
    .join("");
}

function blockToMd(n: TiptapNode): string {
  switch (n.type) {
    case "heading":
      return `## ${inlineToMd(n.content)}`;
    case "horizontalRule":
      return "---";
    case "blockquote":
      return (n.content ?? []).map((c) => `> ${inlineToMd(c.content)}`).join("\n");
    case "bulletList":
    case "orderedList":
      return (n.content ?? []).map((li, i) => `${n.type === "bulletList" ? "-" : `${i + 1}.`} ${(li.content ?? []).map((c) => inlineToMd(c.content)).join(" ")}`).join("\n");
    default:
      return inlineToMd(n.content);
  }
}

/**
 * "Tidy" button: re-format a whole document that was pasted messily.
 * Text blocks are re-read as plain text (keeping bold, italic, links and existing
 * headings/lists) and rebuilt; images, videos and embeds stay where they are.
 */
export function tidyDoc(doc: { type: "doc"; content?: TiptapNode[] }): { type: "doc"; content: TiptapNode[] } {
  const out: TiptapNode[] = [];
  let run: TiptapNode[] = [];
  const flush = () => {
    if (!run.length) return;
    // Paragraphs keep their own line breaks; a blank line separates blocks.
    const text = run.map(blockToMd).join("\n\n");
    // Every line becomes its own block, except consecutive list items / quote lines.
    const item = (l: string) => BULLET.test(l) || NUMBERED.test(l) || QUOTE.test(l);
    const lines = text.split("\n").filter((l) => l.trim());
    const spaced = lines.map((l, i) => (i && !(item(l) && item(lines[i - 1])) ? `\n${l}` : l)).join("\n");
    out.push(...plainTextToNodes(spaced));
    run = [];
  };
  for (const n of doc.content ?? []) {
    if (TEXT_BLOCKS.has(n.type)) run.push(n);
    else {
      flush();
      out.push(n);
    }
  }
  flush();
  return { type: "doc", content: out };
}
