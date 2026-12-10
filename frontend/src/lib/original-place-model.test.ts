import { describe, expect, it } from "vitest";

import { MARK_PREFIX, findPlaceId, getTablePlaceId, listLinePlaces, plantPlaceMarks, readSidePaper, remapPlaceMarks, type OriginalPlace } from "./original-place-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS = `xmlns:w="${W}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"`;

const para = (text: string, withPPr = true) =>
  `<w:p>${withPPr ? '<w:pPr><w:pStyle w:val="Body"/></w:pPr>' : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const docXml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${body}</w:body></w:document>`;
const place = (id: number, ...paths: string[]): OriginalPlace => ({ id, paths });

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, "application/xml");
}

/** 표지(bookmarkStart)를 담은 문단의 글 - 표지를 어디에 심었는지 본다 */
function readMarkedText(xml: string, name: string): string[] {
  const doc = parse(xml);
  return [...doc.getElementsByTagNameNS(W, "bookmarkStart")]
    .filter((mark) => mark.getAttributeNS(W, "name") === name)
    .map((mark) => mark.parentElement?.textContent ?? "");
}

// 추출기(docx_reader.py _iter_tagged)의 경로 조각은 같은 태그 형제 중 1부터 센 순번이다
describe("plantPlaceMarks", () => {
  it("plants a bookmark at the start of each paragraph", () => {
    const parts = { document: docXml(para("first") + para("second")) };
    const result = plantPlaceMarks(parts, [place(7, "document/body/p[2]")]);

    const doc = parse(result.parts.document);
    const second = doc.getElementsByTagNameNS(W, "p")[1];
    const kids = [...second.children].map((child) => child.localName);
    expect(kids.slice(0, 3)).toEqual(["pPr", "bookmarkStart", "bookmarkEnd"]);
    expect(second.children[1].getAttributeNS(W, "name")).toBe(`${MARK_PREFIX}0`);
    expect(result.marks.get(7)?.[0]).toEqual({ id: "sopa_0", paint: "p", exact: true });
    expect(result.missed).toBe(0);
  });

  it("plants as the first child when the paragraph has no properties", () => {
    const parts = { document: docXml(para("bare", false)) };
    const result = plantPlaceMarks(parts, [place(1, "document/body/p[1]")]);
    const p = parse(result.parts.document).getElementsByTagNameNS(W, "p")[0];
    expect(p.firstElementChild?.localName).toBe("bookmarkStart");
  });

  it("opens an empty self-closing paragraph to hold the mark", () => {
    const result = plantPlaceMarks({ document: docXml(`${para("a")}<w:p/>`) }, [place(1, "document/body/p[2]")]);
    const p = parse(result.parts.document).getElementsByTagNameNS(W, "p")[1];
    expect([...p.children].map((child) => child.localName)).toEqual(["bookmarkStart", "bookmarkEnd"]);
  });

  it("skips past a paragraph property block that holds an older copy", () => {
    const props = '<w:pPr><w:jc w:val="left"/><w:pPrChange w:id="1"><w:pPr><w:jc w:val="right"/></w:pPr></w:pPrChange></w:pPr>';
    const result = plantPlaceMarks({ document: docXml(`<w:p>${props}<w:r><w:t>x</w:t></w:r></w:p>`) }, [place(1, "document/body/p[1]")]);
    const p = parse(result.parts.document).getElementsByTagNameNS(W, "p")[0];
    expect([...p.children].map((child) => child.localName)).toEqual(["pPr", "bookmarkStart", "bookmarkEnd", "r"]);
  });

  it("still plants when the text has a paragraph tag the tree does not", () => {
    const result = plantPlaceMarks({ document: docXml(`<!-- <w:p> -->${para("a")}${para("b")}`) }, [place(1, "document/body/p[2]")]);
    expect(readMarkedText(result.parts.document, "sopa_0")).toEqual(["b"]);
  });

  it("marks the first paragraph of a table cell", () => {
    const cells = (row: number) =>
      [1, 2, 3].map((col) => `<w:tc><w:tcPr/>${para(`r${row}c${col}a`)}${para(`r${row}c${col}b`)}</w:tc>`).join("");
    const table = `<w:tbl><w:tblPr/><w:tr>${cells(1)}</w:tr><w:tr>${cells(2)}</w:tr></w:tbl>`;
    const result = plantPlaceMarks({ document: docXml(para("x") + table) }, [place(3, "document/body/tbl[1]/tr[2]/tc[3]")]);

    expect(result.marks.get(3)?.[0]).toMatchObject({ paint: "td", exact: true });
    expect(readMarkedText(result.parts.document, "sopa_0")).toEqual(["r2c3a"]);
  });

  it("paints the whole table for a table path", () => {
    const cells = (row: number) => [1, 2].map((col) => `<w:tc><w:tcPr/>${para(`r${row}c${col}`)}</w:tc>`).join("");
    const table = `<w:tbl><w:tblPr/><w:tr>${cells(1)}</w:tr><w:tr>${cells(2)}</w:tr></w:tbl>`;
    const result = plantPlaceMarks({ document: docXml(para("x") + table) }, [place(4, "document/body/tbl[1]")]);

    expect(result.marks.get(4)?.[0]).toMatchObject({ paint: "table", exact: true });
    expect(readMarkedText(result.parts.document, "sopa_0")).toEqual(["r1c1"]);
  });

  it("walks through wrappers such as content controls", () => {
    const body = `<w:sdt><w:sdtPr/><w:sdtContent>${para("in control")}</w:sdtContent></w:sdt>`;
    const result = plantPlaceMarks({ document: docXml(body) }, [place(1, "document/body/sdt[1]/sdtContent[1]/p[1]")]);
    expect(readMarkedText(result.parts.document, "sopa_0")).toEqual(["in control"]);
  });

  it("keeps bookmark ids above existing ids", () => {
    const old = `<w:p><w:bookmarkStart w:id="900" w:name="_Toc1"/><w:r><w:t>a</w:t></w:r><w:bookmarkEnd w:id="900"/></w:p>`;
    const result = plantPlaceMarks({ document: docXml(old + para("b")) }, [place(1, "document/body/p[2]")]);
    const marks = [...parse(result.parts.document).getElementsByTagNameNS(W, "bookmarkStart")].filter(
      (mark) => mark.getAttributeNS(W, "name") === "sopa_0",
    );
    expect(Number(marks[0].getAttributeNS(W, "id"))).toBeGreaterThan(900);
  });

  it("marks both Choice and Fallback copies of a text box", () => {
    const box = (text: string) => `<w:txbxContent>${para(`${text} one`)}${para(`${text} two`)}</w:txbxContent>`;
    const anchor =
      `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${box("choice")}</wps:txbx></w:drawing></mc:Choice>` +
      `<mc:Fallback><w:pict><v:shape><v:textbox>${box("fallback")}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
    const host = `<w:p><w:pPr/>${anchor}<w:r><w:t>host</w:t></w:r></w:p>`;
    const result = plantPlaceMarks({ document: docXml(host) }, [place(5, "document/body/p[1]/txbx[1]/p[2]")]);

    expect(readMarkedText(result.parts.document, "sopa_0").sort()).toEqual(["choice two", "fallback two"]);
    const ids = [...parse(result.parts.document).getElementsByTagNameNS(W, "bookmarkStart")].map((mark) => mark.getAttributeNS(W, "id"));
    expect(new Set(ids).size).toBe(2);
    expect(result.marks.get(5)?.[0]).toMatchObject({ id: "sopa_0", exact: true });
  });

  it("counts text boxes in document order without the Fallback copies", () => {
    const box = (text: string) => `<w:txbxContent>${para(text)}</w:txbxContent>`;
    const shape = (text: string) =>
      `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${box(`${text} choice`)}</wps:txbx></w:drawing></mc:Choice>` +
      `<mc:Fallback><w:pict><v:textbox>${box(`${text} fallback`)}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
    const host = `<w:p>${shape("first")}${shape("second")}</w:p>`;
    const result = plantPlaceMarks({ document: docXml(host) }, [place(1, "document/body/p[1]/txbx[2]/p[1]")]);
    expect(readMarkedText(result.parts.document, "sopa_0").sort()).toEqual(["second choice", "second fallback"]);
  });

  it("plants marks in header parts", () => {
    const header = `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${NS}>${para("head")}</w:hdr>`;
    const document = docXml(para("body"));
    const result = plantPlaceMarks({ document, header1: header }, [place(2, "header1/p[1]")]);

    expect(readMarkedText(result.parts.header1, "sopa_0")).toEqual(["head"]);
    expect(result.parts.document).toBe(document);
    expect(result.marks.get(2)?.[0]).toMatchObject({ id: "sopa_0", exact: true });
  });

  it("falls back to the nearest ancestor for a shortened path", () => {
    const table = `<w:tbl><w:tr><w:tc>${para("cell")}</w:tc></w:tr></w:tbl>`;
    const result = plantPlaceMarks({ document: docXml(table) }, [place(4, "document/body/tbl[1]/…/p[3]")]);

    const mark = result.marks.get(4)?.[0];
    expect(mark).toMatchObject({ exact: false });
    expect(mark?.id).not.toBe("");
    expect(readMarkedText(result.parts.document, mark?.id ?? "")).toEqual(["cell"]);
    expect(result.missed).toBe(0);
  });

  it("falls back to the paragraph when a step inside it is missing", () => {
    const result = plantPlaceMarks({ document: docXml(para("host")) }, [place(1, "document/body/p[1]/txbx[4]/p[1]")]);
    expect(result.marks.get(1)?.[0]).toMatchObject({ exact: false, paint: "p" });
    expect(readMarkedText(result.parts.document, "sopa_0")).toEqual(["host"]);
  });

  it("reports a missed path", () => {
    const result = plantPlaceMarks({ document: docXml(para("only")) }, [place(9, "document/body/p[99]")]);
    expect(result.marks.get(9)?.[0]).toEqual({ id: "", paint: "p", exact: false });
    expect(result.missed).toBe(1);
  });

  it("reports a path into a part that was not given", () => {
    const result = plantPlaceMarks({ document: docXml(para("only")) }, [place(9, "footer2/p[1]")]);
    expect(result.marks.get(9)?.[0].id).toBe("");
    expect(result.missed).toBe(1);
  });

  it("shares one mark for repeated paths", () => {
    const result = plantPlaceMarks({ document: docXml(para("a") + para("b")) }, [
      place(1, "document/body/p[1]", "document/body/p[2]"),
      place(2, "document/body/p[2]"),
    ]);
    expect(result.marks.get(1)?.map((mark) => mark.id)).toEqual(["sopa_0", "sopa_1"]);
    expect(result.marks.get(2)?.[0].id).toBe("sopa_1");
    expect(readMarkedText(result.parts.document, "sopa_1")).toEqual(["b"]);
  });

  it("plants 3,000 paths without blowing up (browser target 200ms)", () => {
    const body = Array.from({ length: 3000 }, (_, i) => para(`paragraph ${i}`)).join("");
    const places = Array.from({ length: 3000 }, (_, i) => place(i + 1, `document/body/p[${i + 1}]`));
    const parts = { document: docXml(body) };

    // 다섯 번 가운데 가장 빠른 것을 1500ms와 견준다 - 200ms는 브라우저 목표이고 이 시험은 jsdom(로컬 약 55ms)에서 돈다. CI 러너는 배포 빌드와 함께 돌아
    // 그 몇 배가 걸려 200ms 단언이 거듭 실패했다(2026-11-27). 여기서는 셈이 제곱으로 느려지는 퇴행만 잡는다
    let result = plantPlaceMarks(parts, places);
    let took = Infinity;
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      result = plantPlaceMarks(parts, places);
      took = Math.min(took, performance.now() - start);
    }

    expect(result.missed).toBe(0);
    expect(result.marks.get(3000)?.[0].id).toBe("sopa_2999");
    expect(took).toBeLessThan(1500);
  });
});

describe("remapPlaceMarks", () => {
  const planted = plantPlaceMarks({ document: docXml(para("a") + para("b")) }, [place(1, "document/body/p[1]"), place(2, "document/body/p[2]")]);

  it("pairs new line ids with the marks already planted at the same paths", () => {
    // 줄 2를 둘로 나눴다 - 두 줄 모두 같은 문단에서 났다
    const marks = remapPlaceMarks(planted.byPath, [place(1, "document/body/p[1]"), place(8, "document/body/p[2]"), place(9, "document/body/p[2]")]);

    expect(marks?.get(8)).toEqual(planted.marks.get(2));
    expect(marks?.get(9)).toEqual(planted.marks.get(2));
    expect(marks?.has(2)).toBe(false);
  });

  it("asks for a new drawing when a path was never planted", () => {
    expect(remapPlaceMarks(planted.byPath, [place(1, "document/body/p[1]"), place(3, "document/body/p[3]")])).toBeNull();
  });

  it("keeps an empty set of places", () => {
    expect(remapPlaceMarks(planted.byPath, [])?.size).toBe(0);
  });
});

describe("listLinePlaces", () => {
  it("lists every line with a place, grouped lines first and then the lines outside any group", () => {
    const document = {
      groups: [
        { lines: [{ id: 1, xml_path: "document/body/p[1]" }, { id: 2, xml_path: "" }] },
        { lines: [{ id: 3, xml_path: "document/body/tbl[1]/tr[1]/tc[1]" }] },
      ],
      ungrouped_lines: [{ id: 4, xml_path: "header1/p[1]" }],
    };

    expect(listLinePlaces(document)).toEqual([place(1, "document/body/p[1]"), place(3, "document/body/tbl[1]/tr[1]/tc[1]"), place(4, "header1/p[1]")]);
    expect(listLinePlaces({ groups: [] })).toEqual([]);
  });

  it("puts the places of hidden numbered lines last, after every shown line (1차 N1)", () => {
    const document = { groups: [{ lines: [{ id: 2, xml_path: "document/body/p[2]" }] }], hidden_numbers: [{ id: 1, xml_path: "document/body/p[1]" }] };

    expect(listLinePlaces(document)).toEqual([place(2, "document/body/p[2]"), place(1, "document/body/p[1]")]);
  });

  it("adds every table with a place after the lines, under ids that never meet a line id", () => {
    // 표 머리 줄을 누르면 Preview가 그 표로 간다(사용자 요청 2026-12-06) - 표 자리는 미리 심어 다시 그리지 않는다
    const document = {
      groups: [{ lines: [{ id: 3, xml_path: "document/body/tbl[1]/tr[1]/tc[1]" }] }],
      tables: [{ index: 0, xml_path: "document/body/tbl[1]" }, { index: 1, xml_path: "" }, { index: 2, xml_path: "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]" }],
    };

    const places = listLinePlaces(document);

    expect(places).toEqual([place(3, "document/body/tbl[1]/tr[1]/tc[1]"), place(-1, "document/body/tbl[1]"), place(-3, "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]")]);
    expect(getTablePlaceId(0)).toBe(-1);
    expect(findPlaceId(places, "document/body/tbl[1]")).toBe(-1);
    expect(findPlaceId(places, "document/body/tbl[9]")).toBeUndefined();
  });
});

describe("readSidePaper", () => {
  it("places the shown lines first and the hidden ones after them, each by its line id, with the server numbers and the tables", () => {
    const line = (id: number, xml_path: string, hidden = false, number: string | null = null) => ({ id, xml_path, hidden, number });
    const read = readSidePaper({
      lines: [line(1, "document/body/p[1]", true, "1."), line(2, "document/body/p[1]", false, "1."), line(3, ""), line(4, "document/body/p[3]")],
      tables: [{ index: 0, xml_path: "document/body/tbl[1]" }],
    });

    expect(read.places).toEqual([
      { id: 2, paths: ["document/body/p[1]"] },
      { id: 4, paths: ["document/body/p[3]"] },
      { id: 1, paths: ["document/body/p[1]"] },
      { id: getTablePlaceId(0), paths: ["document/body/tbl[1]"] },
    ]);
    expect(read.numbers.get(1)).toBe("1.");
    expect(read.numbers.get(3)).toBeNull();
  });
});

describe("findPlaceId", () => {
  it("finds only a place that holds that one path - a To-be section holding the same block is not a jump place", () => {
    const places = [place(2, "document/body/p[3]", "document/body/p[4]"), place(-5, "document/body/p[4]")];

    expect(findPlaceId(places, "document/body/p[4]")).toBe(-5);
    expect(findPlaceId(places, "document/body/p[3]")).toBeUndefined();
  });
});

describe("plantPlaceMarks for a table place", () => {
  it("marks the first paragraph of the table and paints the whole table", () => {
    const table = `<w:tbl><w:tr><w:tc>${para("cell one")}</w:tc><w:tc>${para("cell two")}</w:tc></w:tr></w:tbl>`;
    const result = plantPlaceMarks({ document: docXml(para("before") + table) }, [place(-1, "document/body/tbl[1]")]);

    const [mark] = result.marks.get(-1) ?? [];
    expect(mark).toMatchObject({ paint: "table", exact: true });
    expect(readMarkedText(result.parts.document, mark.id)).toEqual(["cell one"]);
  });
});
