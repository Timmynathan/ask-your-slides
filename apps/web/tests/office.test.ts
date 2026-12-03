import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { countSlides, DOCX_PAGE_CHARS, officePages } from "../lib/uploads/office";
import { countPdfPages, docKind, docTitle, isOldOffice } from "../lib/uploads/documents";

const PNG = new Uint8Array(5000).fill(7);
const rel = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
const relsXml = (...r: string[]) => `<?xml version="1.0"?><Relationships>${r.join("")}</Relationships>`;
const para = (...runs: string[]) => `<a:p>${runs.map((t) => `<a:r><a:t>${t}</a:t></a:r>`).join("")}</a:p>`;

function pptx() {
  return zipSync({
    "ppt/presentation.xml": strToU8(`<p:presentation><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": strToU8(relsXml(rel("rId2", "slide", "slides/slide1.xml"), rel("rId3", "slide", "slides/slide2.xml"))),
    // slide2 comes first in the presentation's list.
    "ppt/slides/slide2.xml": strToU8(`<p:sld>${para("Demand &amp; Supply")}${para("Price ", "rises")}<p:pic><a:blip r:embed="rId1"/></p:pic></p:sld>`),
    "ppt/slides/_rels/slide2.xml.rels": strToU8(relsXml(rel("rId1", "image", "../media/image1.png"), rel("rId2", "chart", "../charts/chart1.xml"), rel("rId3", "notesSlide", "../notesSlides/notesSlide1.xml"))),
    "ppt/slides/slide1.xml": strToU8(`<p:sld>${para("Second slide")}</p:sld>`),
    "ppt/media/image1.png": PNG,
    "ppt/charts/chart1.xml": strToU8(`<c:chartSpace><c:title>${para("Sales")}</c:title><c:ser><c:tx><c:v>2024</c:v></c:tx><c:cat><c:pt><c:v>Q1</c:v></c:pt><c:pt><c:v>Q2</c:v></c:pt></c:cat><c:val><c:pt><c:v>10</c:v></c:pt><c:pt><c:v>12</c:v></c:pt></c:val></c:ser></c:chartSpace>`),
    "ppt/notesSlides/notesSlide1.xml": strToU8(`<p:notes><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr>${para("1")}</p:sp>${para("Say this aloud")}</p:notes>`),
  });
}

function docx(body: string) {
  return zipSync({
    "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`),
    "word/_rels/document.xml.rels": strToU8(relsXml(rel("rId5", "image", "media/image1.png"))),
    "word/media/image1.png": PNG,
  });
}
const wp = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;

describe("officePages: PowerPoint", () => {
  const pages = officePages(pptx(), "pptx");
  it("follows the presentation's slide order", () => {
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0].text.startsWith("Demand & Supply\nPrice rises")).toBe(true);
    expect(pages[1].text).toBe("Second slide");
  });
  it("keeps the slide's pictures, chart data and speaker notes (not the slide number)", () => {
    expect(pages[0].images.map((i) => i.path)).toEqual(["ppt/media/image1.png"]);
    expect(pages[0].text).toContain("[Chart data]\nSales\n2024: Q1: 10; Q2: 12");
    expect(pages[0].text).toContain("Speaker notes:\nSay this aloud");
    expect(pages[0].text).not.toMatch(/Speaker notes:\n1\b/);
  });
  it("counts slides from the file list", () => {
    expect(countSlides(pptx())).toBe(2);
  });
});

describe("officePages: Word", () => {
  it("splits on page breaks and keeps pictures and table cells", () => {
    const pages = officePages(
      docx(`${wp("Intro")}<w:p><w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r></w:p><w:tbl><w:tr><w:tc>${wp("A")}</w:tc><w:tc>${wp("B")}</w:tc></w:tr></w:tbl><w:p><w:r><w:br w:type="page"/></w:r></w:p>${wp("Second page")}`),
      "docx",
    );
    expect(pages).toHaveLength(2);
    expect(pages[0].text).toContain("Intro");
    expect(pages[0].text).toMatch(/A\n \| B/);
    expect(pages[0].images).toHaveLength(1);
    expect(pages[1].text).toBe("Second page");
  });
  it("cuts a long file with no page breaks into page-sized parts", () => {
    const long = Array.from({ length: 40 }, (_, i) => wp(`Paragraph ${i} ${"word ".repeat(40)}`)).join("");
    const pages = officePages(docx(long), "docx");
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((p) => p.text.length <= DOCX_PAGE_CHARS + 300)).toBe(true);
  });
  it("says what to do with a file that isn't a real .docx", () => {
    expect(() => officePages(new Uint8Array([1, 2, 3]), "docx")).toThrow(/Save it again/);
  });
});

describe("documents", () => {
  it("knows the kind from the type or, failing that, the name", () => {
    expect(docKind({ type: "application/pdf" })).toBe("pdf");
    expect(docKind({ type: "", name: "Week 3.PPTX" })).toBe("pptx");
    expect(docKind({ type: "image/jpeg", name: "a.jpg" })).toBeNull();
    expect(isOldOffice({ type: "", name: "notes.doc" })).toBe(true);
    expect(docTitle("Lecture 2.docx")).toBe("Lecture 2");
  });
  it("counts PDF pages, not the /Pages tree", () => {
    const pdf = new TextEncoder().encode("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type /Page >> << /Type /PageLabel >>");
    expect(countPdfPages(pdf)).toBe(2);
  });
});
