// 도형 흐름도 표지 - 서버 목록(xml_path · index)으로 문단 안 도형 그림 덩이를 찾아 책갈피로 바꾸는지
import { describe, expect, it } from "vitest";

import type { DrawingPlace } from "./api-documents";
import { DRAWING_MARK_PREFIX, listShapeDrawings, markDrawings } from "./original-drawing-model";

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"',
  'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
].join(" ");

/** 도형 그림 하나(root = wpc:wpc · wpg:wgp, 그림이면 pic:pic) - id로 어느 덩이인지 알아본다 */
const SHAPE = '<wps:wsp><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="10" cy="10"/></a:xfrm></wps:spPr></wps:wsp>';
/** 캔버스 · 묶음은 읽을 도형 하나를 든다(추출기가 도형 그림으로 세는 꼴) - empty면 빈 캔버스, cx는 틀 폭 */
const drawing = (root: string, id: string, { empty = false, cx = 952500 } = {}) => {
  const inner = root === "pic:pic" || empty ? `<${root}/>` : `<${root}>${SHAPE}</${root}>`;
  return `<w:drawing><wp:inline><wp:extent cx="${cx}" cy="476250"/><wp:docPr id="${id}" name="d${id}"/><a:graphic><a:graphicData>${inner}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
};
const alternate = (root: string, id: string) =>
  `<mc:AlternateContent><mc:Choice Requires="wpc">${drawing(root, id)}</mc:Choice><mc:Fallback><w:pict><v:rect xmlns:v="urn:schemas-microsoft-com:vml"/></w:pict></mc:Fallback></mc:AlternateContent>`;
const docXml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${body}</w:body></w:document>`;
const row = (key: number, xmlPath: string, index: number): DrawingPlace => ({ key, xml_path: xmlPath, index, w: 952500, h: 476250 });

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, "application/xml");
}

/** 그 문단의 자식 차례(태그 · 책갈피 이름 · 글) - 표지가 어디에 섰는지 본다 */
function readParagraph(xml: string, index: number): string[] {
  const p = parse(xml).getElementsByTagNameNS("http://schemas.openxmlformats.org/wordprocessingml/2006/main", "p").item(index);
  return [...(p?.children ?? [])].map((child) => {
    if (child.localName === "bookmarkStart") return `mark:${child.getAttribute("w:name")}`;
    if (child.localName === "r") return `r:${child.textContent ?? ""}${child.getElementsByTagName("wp:docPr").length > 0 ? "+drawing" : ""}`;
    return child.localName;
  });
}

describe("listShapeDrawings", () => {
  it("counts canvas and group drawings in order, picks the Choice of an AlternateContent and skips pictures and deleted runs", () => {
    // Arrange
    const xml = docXml(
      `<w:p><w:r>${drawing("pic:pic", "1")}</w:r><w:r>${alternate("wpc:wpc", "2")}</w:r><w:del><w:r>${drawing("wpg:wgp", "3")}</w:r></w:del><w:r>${drawing("wpg:wgp", "4")}</w:r></w:p>`,
    );
    const p = parse(xml).getElementsByTagName("w:p").item(0) as Element;

    // Act
    const found = listShapeDrawings(p);

    // Assert - 그림(pic)과 지운 글 안의 묶음은 세지 않는다. 덩이는 AlternateContent째
    expect(found.map((el) => el.localName)).toEqual(["AlternateContent", "drawing"]);
    expect(found[1].getElementsByTagName("wp:docPr").item(0)?.getAttribute("id")).toBe("4");
  });
});

describe("listShapeDrawings - the same drawings the extractor reads", () => {
  it("skips an empty canvas, a picture-only group and a zero-size frame like read_drawing", () => {
    // Arrange - 빈 캔버스 · 사진뿐인 묶음 · 폭 0 틀 다음에 진짜 캔버스
    const xml = docXml(
      `<w:p><w:r>${drawing("wpc:wpc", "1", { empty: true })}</w:r><w:r>${drawing("wpg:wgp", "2", { empty: true })}</w:r><w:r>${drawing("wpc:wpc", "3", { cx: 0 })}</w:r><w:r>${drawing("wpc:wpc", "4")}</w:r></w:p>`,
    );
    const p = parse(xml).getElementsByTagName("w:p").item(0) as Element;

    // Act
    const found = listShapeDrawings(p);

    // Assert - 서버 index 0은 넷째 그림이다
    expect(found.map((el) => el.getElementsByTagName("wp:docPr").item(0)?.getAttribute("id"))).toEqual(["4"]);
  });
});

describe("markDrawings", () => {
  it("replaces the index-th shape group of the paragraph with a bookmark and keeps the other groups", () => {
    // Arrange - 둘째 문단에 도형 그림 둘, 둘째(index 1)만 목록에 있다
    const xml = docXml(
      `<w:p><w:r><w:t>Intro</w:t></w:r></w:p><w:p><w:r><w:t>A</w:t>${alternate("wpc:wpc", "1")}<w:t>B</w:t></w:r><w:r>${drawing("wpg:wgp", "2")}</w:r></w:p>`,
    );

    // Act
    const { parts, marked } = markDrawings({ document: xml }, [row(7, "document/body/p[2]", 1)]);

    // Assert
    expect(marked).toEqual([7]);
    expect(readParagraph(parts.document, 1)).toEqual(["r:AB+drawing", `mark:${DRAWING_MARK_PREFIX}7`, "bookmarkEnd"]);
    expect(parts.document).toContain('id="1"');
    expect(parts.document).not.toContain('id="2"');
  });

  it("splits the run around the group so the mark stands where the drawing was", () => {
    // Arrange
    const xml = docXml(`<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>A</w:t>${alternate("wpc:wpc", "1")}<w:t>B</w:t></w:r></w:p>`);

    // Act
    const { parts } = markDrawings({ document: xml }, [row(3, "document/body/p[1]", 0)]);

    // Assert - 뒤 run은 글자 속성을 물려받는다, VML 사본(Fallback)도 함께 빠진다
    expect(readParagraph(parts.document, 0)).toEqual(["r:A", `mark:${DRAWING_MARK_PREFIX}3`, "bookmarkEnd", "r:B"]);
    expect(parse(parts.document).getElementsByTagName("w:r").item(1)?.getElementsByTagName("w:b").length).toBe(1);
    expect(parts.document).not.toContain("w:pict");
  });

  it("marks two groups of one paragraph by their original order", () => {
    // Arrange
    const xml = docXml(`<w:p><w:r>${drawing("wpc:wpc", "1")}</w:r><w:r>${drawing("wpg:wgp", "2")}</w:r></w:p>`);

    // Act
    const { parts, marked } = markDrawings({ document: xml }, [row(5, "document/body/p[1]", 1), row(4, "document/body/p[1]", 0)]);

    // Assert
    expect(marked).toEqual([5, 4]);
    expect(readParagraph(parts.document, 0)).toEqual([`mark:${DRAWING_MARK_PREFIX}4`, "bookmarkEnd", `mark:${DRAWING_MARK_PREFIX}5`, "bookmarkEnd"]);
  });

  it("puts the mark after a hyperlink holding the group - the renderer drops bookmarks inside links", () => {
    // Arrange
    const xml = docXml(`<w:p><w:hyperlink><w:r>${drawing("wpc:wpc", "1")}</w:r></w:hyperlink></w:p>`);

    // Act
    const { parts } = markDrawings({ document: xml }, [row(2, "document/body/p[1]", 0)]);

    // Assert
    expect(readParagraph(parts.document, 0)).toEqual(["hyperlink", `mark:${DRAWING_MARK_PREFIX}2`, "bookmarkEnd"]);
  });

  it("leaves the parts alone when the path, the part or the index is missing", () => {
    // Arrange
    const xml = docXml(`<w:p><w:r>${drawing("wpc:wpc", "1")}</w:r></w:p>`);
    const parts = { document: xml };

    // Act
    const result = markDrawings(parts, [row(1, "document/body/p[9]", 0), row(2, "header1/p[1]", 0), row(3, "document/body/p[1]", 1)]);

    // Assert
    expect(result.marked).toEqual([]);
    expect(result.parts.document).toBe(xml);
  });

  it("follows table cell paths like the line marks do", () => {
    // Arrange
    const xml = docXml(`<w:tbl><w:tr><w:tc><w:p/></w:tc><w:tc><w:p><w:r>${drawing("wpg:wgp", "1")}</w:r></w:p></w:tc></w:tr></w:tbl>`);

    // Act
    const { marked } = markDrawings({ document: xml }, [row(9, "document/body/tbl[1]/tr[1]/tc[2]/p[1]", 0)]);

    // Assert
    expect(marked).toEqual([9]);
  });
});
