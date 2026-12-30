import { describe, expect, it } from "vitest";

import { createFormatReader, findTabStop, type TabStop } from "./original-format-model";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const STYLES = `<w:styles ${NS}>
  <w:docDefaults><w:pPrDefault><w:pPr><w:widowControl w:val="0"/></w:pPr></w:pPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="a"><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Base"><w:basedOn w:val="a"/><w:pPr><w:keepLines/><w:tabs><w:tab w:val="center" w:pos="4500"/></w:tabs></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Child"><w:basedOn w:val="Base"/><w:pPr><w:keepLines w:val="0"/><w:snapToGrid w:val="0"/><w:tabs><w:tab w:val="clear" w:pos="720"/><w:tab w:val="right" w:pos="9000" w:leader="dot"/></w:tabs></w:pPr></w:style>
</w:styles>`;
const TAB = "<w:r><w:tab/></w:r>";

function read(body: string, settings = "") {
  const reader = createFormatReader(STYLES, `<w:settings ${NS}>${settings}</w:settings>`);
  const doc = new DOMParser().parseFromString(`<w:document ${NS}><w:body>${body}</w:body></w:document>`, "application/xml");
  return { formats: reader.readPart(doc, true), defaultTab: reader.defaultTab };
}

const styled = (style: string, inner = "", props = "") => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${props}</w:pPr>${inner}</w:p>`;
const section = (grid: string) => `<w:sectPr><w:docGrid ${grid}/></w:sectPr>`;

describe("createFormatReader", () => {
  it("adds tab stops down the style chain and takes cleared ones out", () => {
    expect(read(styled("Child", TAB)).formats[0]?.tabs).toEqual([
      { pos: 300, align: "center", leader: null },
      { pos: 600, align: "right", leader: "dot" },
    ]);
    expect(read(`<w:p>${TAB}</w:p>`).formats[0]?.tabs).toEqual([{ pos: 48, align: "left", leader: null }]);
  });

  it("takes the nearest value of a switch, off included", () => {
    const { formats } = read(styled("Base") + styled("Child") + styled("Base", "", "<w:widowControl/>"));
    expect(formats).toEqual([{ isWidowAllowed: true, isKept: true }, { isWidowAllowed: true }, { isKept: true }]);
  });

  it("gives each section its own grid and leaves out cells and paragraphs off the grid", () => {
    const cell = "<w:tbl><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>";
    const body = `<w:p/><w:p><w:pPr>${section('w:type="lines" w:linePitch="360"')}</w:pPr></w:p><w:p/>${cell}${styled("Child")}${section('w:type="linesAndChars" w:linePitch="300"')}`;
    expect(read(body).formats.map((format) => format?.grid)).toEqual([24, 24, 20, undefined, undefined]);
    expect(read(body, "<w:compat><w:adjustLineHeightInTable/></w:compat>").formats[3]?.grid).toBe(20);
  });

  it("does not snap to a grid without a type", () => {
    expect(read(`<w:p/>${section('w:linePitch="360"')}`).formats[0]?.grid).toBeUndefined();
  });

  it("reads the default tab distance", () => {
    expect(read("").defaultTab).toBe(48);
    expect(read("", '<w:defaultTabStop w:val="800"/>').defaultTab).toBeCloseTo(53.33, 1);
  });
});

describe("findTabStop", () => {
  const stop = (pos: number, align: TabStop["align"] = "left"): TabStop => ({ pos, align, leader: null });
  const find = (pen: number, stops: TabStop[] = [], hangingAt: number | null = null) => findTabStop({ pen, stops, hangingAt, every: 48, right: 580, margin: 600 })?.pos ?? null;

  it("goes to the next stop, then to the default ones counted from the margin", () => {
    expect([find(10, [stop(100)]), find(100, [stop(100)]), find(10), find(48)]).toEqual([100, 144, 48, 96]);
  });

  it("stops at the hanging indent before the default stops", () => {
    expect([find(10, [], 70), find(10, [stop(30)], 70), find(80, [], 70)]).toEqual([70, 30, 96]);
  });

  it("puts a right stop beyond the margin at the right end and gives up on a left one", () => {
    expect(findTabStop({ pen: 10, stops: [stop(700, "right")], hangingAt: null, every: 48, right: 580, margin: 600 })).toEqual(stop(580, "right"));
    expect([find(10, [stop(590, "right")]), find(10, [stop(700)]), find(577)]).toEqual([590, null, null]);
  });
});
