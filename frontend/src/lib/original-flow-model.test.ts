import { describe, expect, it } from "vitest";

import { planFlow, readBandKey } from "./original-flow-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SAVED = "<w:lastRenderedPageBreak/>";
const BREAK = '<w:br w:type="page"/>';

const p = (inner: string, props = "") => `<w:p>${props === "" ? "" : `<w:pPr>${props}</w:pPr>`}<w:r>${inner}</w:r></w:p>`;
const t = (text: string) => `<w:t>${text}</w:t>`;
const cell = (inner: string, merge = "") => `<w:tc><w:tcPr>${merge}</w:tcPr>${inner}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`;
const section = (inner = "", size = 'w:w="11906" w:h="16838"') => `<w:sectPr>${inner}<w:pgSz ${size}/></w:sectPr>`;
const ref = (kind: "header" | "footer", id: string, type = "default") => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`;

/** 본문을 계획한다 - startsPage는 pageBreakBefore를 가진 문단들, 머리말의 서명은 readBand가 준다 */
function plan(body: string, savedPages: number | null = null, readBand: (id: string) => string | null = (id) => id) {
  const doc = new DOMParser().parseFromString(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`, "application/xml");
  const startsPage = new Set([...doc.getElementsByTagNameNS(W, "pageBreakBefore")].map((el) => el.closest("p") as Element));
  const result = planFlow(doc, { startsPage, readBand, savedPages });
  const marks = [...doc.getElementsByTagNameNS(W, "bookmarkStart")].map((el) => (el.getAttributeNS(W, "name") ?? "").replace(/_\d+$/, "")).filter((name) => /^sopa(?:break|page)/.test(name));
  return { ...result, marks, doc };
}

describe("page counting", () => {
  it("trusts the count only when it matches the page count saved in the file", () => {
    const body = p(t("a")) + p(SAVED + t("b")) + p(t("c") + SAVED + t("d")) + section();
    expect(plan(body, 3).pages).toBe(3);
    expect(plan(body, 4).pages).toBe(0);
    expect(plan(body).pages).toBe(0);
  });

  it("shows no numbers for a file without saved page marks", () => {
    expect(plan(p(t("a") + BREAK) + p(t("b")) + section(), 2).pages).toBe(0);
  });

  it("counts a manual break and the saved mark right after it once", () => {
    const { pages, marks } = plan(p(t("a") + BREAK) + p(SAVED + t("b")) + section(), 2);
    expect(pages).toBe(2);
    expect(marks).toEqual(["sopabreak_2"]);
  });

  it("counts a page that holds only a shape drawing", () => {
    const drawing = '<w:p><w:bookmarkStart w:id="1" w:name="sopadraw_1"/><w:bookmarkEnd w:id="1"/></w:p>';
    expect(plan(p(t("a") + BREAK) + drawing + p(SAVED + t("b")) + section(), 3).pages).toBe(3);
  });

  it("counts two breaks in a row as a blank page", () => {
    expect(plan(p(t("a") + BREAK) + p(BREAK) + p(SAVED + t("b")) + section(), 3).pages).toBe(3);
  });

  it("counts the marks of one table row once and lets a merged cell run on", () => {
    const table = `<w:tbl>${row(cell(p(t("m") + SAVED + t("m2")), '<w:vMerge w:val="restart"/>'), cell(p(t("a"))))}${row(cell(p(""), "<w:vMerge/>"), cell(p(SAVED + t("b"))))}${row(cell(p(SAVED + t("c"))), cell(p(SAVED + t("d"))))}</w:tbl>`;
    const { pages, marks } = plan(table + p(t("end")) + section(), 3);
    expect(pages).toBe(3);
    expect(marks).toEqual(["sopapage_2", "sopapage_3"]);
  });

  it("puts the line of a paragraph that starts a page before the paragraph, and not at the very start", () => {
    const { marks } = plan(p(t("a"), "<w:pageBreakBefore/>") + p(t("b"), "<w:pageBreakBefore/>") + section());
    expect(marks).toEqual(["sopabreak_lead_2"]);
  });

  it("ignores a break inside a table cell the way Word does", () => {
    expect(plan(`<w:tbl>${row(cell(p(t("a") + BREAK + t("b"))))}</w:tbl>` + p(t("c")) + section()).marks).toEqual([]);
  });

  it("leaves no break the renderer would split a paragraph at", () => {
    const { doc } = plan(p(t("a") + BREAK + t("b")) + p(SAVED + t("c"), "<w:pageBreakBefore/>") + section());
    for (const name of ["lastRenderedPageBreak", "pageBreakBefore", "br"]) expect(doc.getElementsByTagNameNS(W, name)).toHaveLength(0);
  });
});

describe("sections and bands", () => {
  const LANDSCAPE = 'w:w="16838" w:h="11906"';

  it("starts a new page at a section unless it is continuous on the same paper", () => {
    const body = p(t("a"), section()) + p(t("b"), section('<w:type w:val="continuous"/>')) + p(t("c"), section('<w:type w:val="continuous"/>', LANDSCAPE)) + p(SAVED + t("d")) + section();
    const { sections } = plan(body, 3);
    expect(sections.map((one) => [one.page, one.isContinuous])).toEqual([[1, false], [1, true], [2, false], [3, false]]);
  });

  it("inherits bands from the section before and draws the same content once", () => {
    const content = (id: string) => (id === "rId3" ? "SAME" : id === "rId1" ? "SAME" : id === "rId9" ? null : id);
    const body = p(t("a"), section(ref("header", "rId1") + ref("footer", "rId2"))) + p(t("b"), section()) + p(t("c")) + section(ref("header", "rId3") + ref("footer", "rId9"));
    const { sections, bands } = plan(body, null, content);
    expect(bands).toEqual(["header", "footer"]);
    expect(sections.map((one) => [one.bands.header, one.bands.footer])).toEqual([[0, 1], [0, 1], [0, null]]);
  });

  it("uses the first page header only where the section asks for one", () => {
    const refs = ref("header", "rId1", "first") + ref("header", "rId2");
    expect(plan(p(t("a")) + section(refs)).sections[0]).toMatchObject({ hasCover: false, bands: { firstHeader: null } });
    const { sections, bands } = plan(p(t("a")) + section(`${refs}<w:titlePg/>`));
    expect(bands).toHaveLength(2);
    expect(sections[0]).toMatchObject({ hasCover: true });
    expect(sections[0].bands.firstHeader).not.toBe(sections[0].bands.header);
  });
});

describe("even page bands", () => {
  it("reads them only when the file turns them on", () => {
    const parse = () => new DOMParser().parseFromString(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${p(t("a"))}${section(ref("header", "rId1") + ref("header", "rId2", "even"))}</w:body></w:document>`, "application/xml");
    const input = { startsPage: new Set<Element>(), readBand: (id: string) => id, savedPages: null };
    expect(planFlow(parse(), input).bands).toHaveLength(1);
    expect(planFlow(parse(), { ...input, hasEvenBands: true }).sections[0].bands).toMatchObject({ header: 0, evenHeader: 1 });
  });
});

describe("readBandKey", () => {
  const key = (inner: string, targets = new Map<string, string>()) => readBandKey(`<w:hdr xmlns:w="${W}" xmlns:r="${R}">${inner}</w:hdr>`, targets);

  it("is null for a header with nothing in it", () => {
    expect(key("<w:p/>")).toBeNull();
    expect(key(p(t(" ")))).toBeNull();
  });

  it("keeps a header that holds only a shape drawing", () => {
    const drawn = (n: number) => key(`<w:p><w:bookmarkStart w:id="${n}" w:name="sopadraw_${n}"/><w:bookmarkEnd w:id="${n}"/></w:p>`);
    expect(drawn(1)).not.toBeNull();
    expect(drawn(1)).not.toBe(drawn(2));
  });

  it("tells headers apart by what they show", () => {
    expect(key(p(t("A")))).toBe(key(p(t("A"))));
    expect(key(p(t("A")))).not.toBe(key(p(t("B"))));
  });
});
