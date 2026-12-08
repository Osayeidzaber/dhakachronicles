import { describe, expect, it } from "vitest";
import { cleanPastedHtml, htmlHasStructure, plainTextToNodes } from "@/lib/content/paste";

const types = (text: string) => plainTextToNodes(text).map((n) => n.type);

describe("paste auto-format", () => {
  it("splits blank-line separated text into paragraphs and joins wrapped lines", () => {
    const nodes = plainTextToNodes("The first line of a long paragraph that wraps because the\nwindow was narrow.\n\nSecond paragraph.");
    expect(nodes).toHaveLength(2);
    expect(nodes[0].content?.[0].text).toBe("The first line of a long paragraph that wraps because the window was narrow.");
  });

  it("treats every line as a paragraph when there are no blank lines", () => {
    expect(types("One.\nTwo.\nThree.")).toEqual(["paragraph", "paragraph", "paragraph"]);
  });

  it("detects headings, lists, quotes and rules", () => {
    const text = "Intro sentence here.\n\n## Background\n\n- one\n- two\n\n1. first\n2) second\n\n> a quote\n\n---\n\nEnd.";
    expect(types(text)).toEqual(["paragraph", "heading", "bulletList", "orderedList", "blockquote", "horizontalRule", "paragraph"]);
  });

  it("turns a short standalone line into a sub-heading", () => {
    expect(types("Opening paragraph of the story.\n\nWhat happened next\n\nMore text follows here.")).toEqual(["paragraph", "heading", "paragraph"]);
  });

  it("handles Bangla numbering and danda", () => {
    expect(types("১. প্রথম\n২. দ্বিতীয়")).toEqual(["orderedList"]);
    expect(types("শুরু।\n\nএটি একটি বাক্য।\n\nশেষ।")).toEqual(["paragraph", "paragraph", "paragraph"]);
  });

  it("parses bold, italic and links", () => {
    const [p] = plainTextToNodes("A **bold** and *italic* word, see https://example.com.");
    const marks = p.content?.map((n) => n.marks?.[0]?.type ?? null);
    expect(marks).toEqual([null, "bold", null, "italic", null, "link", null]);
  });

  it("cleans styled HTML but keeps structure", () => {
    const html = '<b style="font-weight:normal" id="docs"><p dir="ltr" style="color:red"><span style="font-weight:700">Hi</span></p><h1>T</h1></b>';
    expect(cleanPastedHtml(html)).toBe("<p><strong>Hi</strong></p><h2>T</h2>");
    expect(htmlHasStructure(html)).toBe(true);
    expect(htmlHasStructure("<meta><span>just text</span>")).toBe(false);
  });
});

describe("tidy button", () => {
  it("rebuilds a messy pasted doc and keeps images in place", async () => {
    const { tidyDoc } = await import("@/lib/content/paste");
    const doc = {
      type: "doc" as const,
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Intro sentence." }, { type: "hardBreak" }, { type: "text", text: "Background" }, { type: "hardBreak" }, { type: "text", text: "- a" }, { type: "hardBreak" }, { type: "text", text: "- b" }] },
        { type: "image", attrs: { src: "x" } },
        { type: "paragraph", content: [{ type: "text", text: "Bold", marks: [{ type: "bold" }] }, { type: "text", text: " end." }] },
      ],
    };
    const out = tidyDoc(doc).content;
    expect(out.map((n) => n.type)).toEqual(["paragraph", "heading", "bulletList", "image", "paragraph"]);
    expect(out[4].content?.[0].marks?.[0].type).toBe("bold");
  });
});

describe("detects structure without any markers", () => {
  const s = (n: number, w = "The minister said the plan would go ahead next month") => Array.from({ length: n }, (_, i) => `${w} number ${i}.`).join(" ");

  it("splits a wall of text into paragraphs", () => {
    const nodes = plainTextToNodes(s(20));
    expect(nodes.length).toBeGreaterThan(2);
    expect(nodes.every((n) => n.type === "paragraph")).toBe(true);
  });

  it("finds sub-headings and lists in unmarked text", () => {
    const text = `${s(2)}\nWhat the government said\n${s(2)}\nKey points\nFuel prices up\nNew bus routes\nSchool hours changed\n${s(1)}`;
    expect(types(text)).toEqual(["paragraph", "heading", "paragraph", "bulletList", "paragraph"]);
  });

  it("does not merge short lines when blank lines are used elsewhere", () => {
    expect(types(`${s(2)}\n\nRice\nLentils\nOil\n\n${s(1)}`)).toEqual(["paragraph", "bulletList", "paragraph"]);
  });
});
