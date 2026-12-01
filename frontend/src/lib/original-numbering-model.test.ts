import { describe, expect, it } from "vitest";

import { buildListInstanceMap, findNumberingPart, rewriteNumIds } from "./original-numbering-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const LEVELS =
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>' +
  '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2."/></w:lvl>' +
  '<w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2.%3."/></w:lvl>';

const numbering = (inner: string) => `<?xml version="1.0"?><w:numbering xmlns:w="${W}">${inner}</w:numbering>`;
const num = (id: string, abstractId: string, extra = "") => `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/>${extra}</w:num>`;
const numPr = (id: string, level = 0) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;

describe("buildListInstanceMap", () => {
  it("points every plain num of one abstract list at the smallest numId and leaves startOverride and numId 0 alone", () => {
    const xml = numbering(
      `<w:abstractNum w:abstractNumId="0">${LEVELS}</w:abstractNum>` +
        num("1", "0") +
        num("8", "0") +
        num("9", "0", '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>'),
    );

    const map = buildListInstanceMap(xml);

    expect(map.get("8")).toBe("1");
    expect(map.has("1")).toBe(false); // 대표는 제자리
    expect(map.has("9")).toBe(false); // 다시 세기의 뜻을 지킨다
    expect(map.has("0")).toBe(false);
    expect(map.size).toBe(1);
  });

  it("does not join nums whose abstract list follows a list style (numStyleLink)", () => {
    const xml = numbering(
      `<w:abstractNum w:abstractNumId="3"><w:styleLink w:val="OutlineList"/>${LEVELS}</w:abstractNum>` +
        `<w:abstractNum w:abstractNumId="4"><w:numStyleLink w:val="OutlineList"/></w:abstractNum>` +
        num("5", "4") +
        num("6", "4") +
        num("7", "3"),
    );

    const map = buildListInstanceMap(xml);

    expect(map.has("5")).toBe(false);
    expect(map.has("6")).toBe(false);
    expect(map.size).toBe(0);
  });

  it("picks the representative among the nums that exist, by number not by text", () => {
    const xml = numbering(
      `<w:abstractNum w:abstractNumId="2">${LEVELS}</w:abstractNum>` +
        num("12", "2") +
        num("10", "2") +
        num("9", "2") +
        num("11", "7"), // 없는 abstractNum을 가리키는 num은 묶지 않는다
    );

    const map = buildListInstanceMap(xml);

    expect(Object.fromEntries(map)).toEqual({ "10": "9", "12": "9" });
  });

  it("returns an empty map for broken or missing numbering", () => {
    expect(buildListInstanceMap("<w:numbering").size).toBe(0);
    expect(buildListInstanceMap("").size).toBe(0);
  });
});

describe("rewriteNumIds", () => {
  const map = new Map([["8", "1"]]);

  it("rewrites numIds in paragraph and style numPr and keeps numId 0 and unmapped ids", () => {
    const styles =
      `<?xml version="1.0"?><w:styles xmlns:w="${W}">` +
      `<w:style w:type="paragraph" w:styleId="Heading1"><w:pPr>${numPr("8")}</w:pPr></w:style>` +
      `<w:style w:type="paragraph" w:styleId="Heading3"><w:pPr>${numPr("1", 2)}</w:pPr></w:style>` +
      `<w:style w:type="paragraph" w:styleId="Plain"><w:pPr>${numPr("0")}</w:pPr></w:style></w:styles>`;
    const body =
      `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>` +
      `<w:p><w:pPr>${numPr("8", 1)}</w:pPr><w:r><w:t>A</w:t></w:r></w:p>` +
      `<w:p><w:pPr>${numPr("9")}</w:pPr><w:r><w:t>B</w:t></w:r></w:p>` +
      `<w:p><w:pPr>${numPr("0")}</w:pPr><w:r><w:t>C</w:t></w:r></w:p></w:body></w:document>`;

    const readIds = (xml: string) =>
      [...new DOMParser().parseFromString(xml, "application/xml").getElementsByTagNameNS(W, "numId")].map((el) => el.getAttributeNS(W, "val"));

    expect(readIds(rewriteNumIds(styles, map))).toEqual(["1", "1", "0"]);
    expect(readIds(rewriteNumIds(body, map))).toEqual(["1", "9", "0"]);
  });

  it("returns the same text when there is nothing to rewrite", () => {
    const body = `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body><w:p><w:pPr>${numPr("9")}</w:pPr></w:p></w:body></w:document>`;

    expect(rewriteNumIds(body, map)).toBe(body);
    expect(rewriteNumIds(body.replace('w:val="9"', 'w:val="8"'), new Map())).toBe(body.replace('w:val="9"', 'w:val="8"'));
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
