import { describe, expect, it } from "vitest";

import { findNumberingPart, readNumberedLevels, readLineNumbers } from "./original-numbering-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const LEVELS =
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>' +
  '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2."/></w:lvl>' +
  '<w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2.%3."/></w:lvl>';

const numbering = (inner: string) => `<?xml version="1.0"?><w:numbering xmlns:w="${W}">${inner}</w:numbering>`;
const num = (id: string, abstractId: string, extra = "") => `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/>${extra}</w:num>`;

describe("readNumberedLevels", () => {
  it("keys every num and level whose marker is a number, with the suffix after the marker", () => {
    const xml = numbering(
      `<w:abstractNum w:abstractNumId="0">${LEVELS}</w:abstractNum>` +
        num("1", "0") +
        num("8", "0") +
        num("9", "0", '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>'),
    );

    const levels = readNumberedLevels(xml);

    // 묶지 않는다 - 서로 다른 numId라도 같은 abstractNum의 수준이면 모두 번호 수준
    expect([...levels.keys()].sort()).toEqual(["1-0", "1-1", "1-2", "8-0", "8-1", "8-2", "9-0", "9-1", "9-2"]);
    expect(levels.get("8-2")).toBe("\t"); // suff 없음 = 탭(Word 기본)
  });

  it("leaves bullets, pictures, none and marker text without a level number out", () => {
    const xml = numbering(
      '<w:abstractNum w:abstractNumId="1">' +
        '<w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="\u2022"/></w:lvl>' +
        '<w:lvl w:ilvl="1"><w:numFmt w:val="none"/><w:lvlText w:val="%2"/></w:lvl>' +
        '<w:lvl w:ilvl="2"><w:numFmt w:val="decimal"/><w:lvlText w:val="Note"/></w:lvl>' +
        '<w:lvl w:ilvl="3"><w:numFmt w:val="bullet"/><w:lvlText w:val="%4"/></w:lvl>' +
        '<w:lvl w:ilvl="4"><w:lvlText w:val="%5)"/><w:suff w:val="space"/></w:lvl>' +
        '<w:lvl w:ilvl="5"><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%6."/><w:suff w:val="nothing"/></w:lvl>' +
        "</w:abstractNum>" +
        num("3", "1"),
    );

    const levels = readNumberedLevels(xml);

    // numFmt이 없으면 Word처럼 decimal
    expect(Object.fromEntries(levels)).toEqual({ "3-4": "\u00a0", "3-5": "" });
  });

  it("skips lists that follow a list style and nums pointing at missing lists", () => {
    const xml = numbering(
      `<w:abstractNum w:abstractNumId="4"><w:numStyleLink w:val="OutlineList"/></w:abstractNum>` + num("5", "4") + num("11", "7"),
    );

    expect(readNumberedLevels(xml).size).toBe(0);
    expect(readNumberedLevels("<w:numbering").size).toBe(0);
    expect(readNumberedLevels("").size).toBe(0);
  });
});

describe("readLineNumbers", () => {
  it("reads the server's number of every line, grouped or not, and null for lines without one", () => {
    const document = {
      groups: [{ lines: [{ id: 1, number: "7.1" }, { id: 2, number: null }] }, { lines: [{ id: 3, number: "1)" }] }],
      ungrouped_lines: [{ id: 4, number: "2." }],
    };

    expect(readLineNumbers(document)).toEqual(
      new Map<number, string | null>([
        [1, "7.1"],
        [2, null],
        [3, "1)"],
        [4, "2."],
      ]),
    );
    expect(readLineNumbers({ groups: [] }).size).toBe(0);
  });

  it("also reads the numbers of hidden lines the server sent without the lines (1차 N1)", () => {
    const document = { groups: [{ lines: [{ id: 2, number: null }] }], hidden_numbers: [{ id: 1, number: "6.1.1.1." }] };

    expect(readLineNumbers(document)).toEqual(new Map<number, string | null>([[2, null], [1, "6.1.1.1."]]));
  });
});

describe("findNumberingPart", () => {
  const rels = (target: string, type = "numbering") =>
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;

  it("resolves the numbering target of the document relationships", () => {
    expect(findNumberingPart(rels("numbering.xml"))).toBe("word/numbering.xml");
    expect(findNumberingPart(rels("lists/numbering2.xml"))).toBe("word/lists/numbering2.xml");
    expect(findNumberingPart(rels("/word/num.xml"))).toBe("word/num.xml");
    expect(findNumberingPart(rels("../custom/num.xml"))).toBe("custom/num.xml");
  });

  it("falls back to word/numbering.xml without relationships or a numbering target", () => {
    expect(findNumberingPart(null)).toBe("word/numbering.xml");
    expect(findNumberingPart(rels("fontTable.xml", "fontTable"))).toBe("word/numbering.xml");
  });
});
