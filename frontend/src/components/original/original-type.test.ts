import { afterEach, describe, expect, it } from "vitest";

import { fitLineHeights, isHangulBreakAllowed, scaleLineHeights } from "./original-type";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

afterEach(() => document.body.replaceChildren());

describe("scaleLineHeights", () => {
  it("turns multiples into multiples of the font's own line", () => {
    expect(scaleLineHeights("p.a { line-height: 1.08; margin: 0 }")).toBe("p.a { --ov-lines: 1.08; line-height: calc(1.08 * var(--ov-line)); margin: 0 }");
  });

  it("keeps fixed lines and reads 'at least' as the larger of the two", () => {
    expect(scaleLineHeights("line-height: 14pt;")).toBe("--ov-lines: 0; line-height: 14pt;");
    expect(scaleLineHeights("line-height: calc(100% + 12pt);")).toBe("--ov-lines: 12pt; line-height: max(12pt, 1em * var(--ov-line));");
  });
});

describe("isHangulBreakAllowed", () => {
  const build = (normal: string, defaults = "") =>
    `<w:styles xmlns:w="${W}"><w:docDefaults><w:pPrDefault><w:pPr>${defaults}</w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="b"><w:pPr><w:wordWrap w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:default="1" w:styleId="a"><w:pPr>${normal}</w:pPr></w:style></w:styles>`;

  it("reads the default paragraph style, then the document defaults", () => {
    expect(isHangulBreakAllowed(build('<w:wordWrap w:val="0"/>'))).toBe(true);
    expect(isHangulBreakAllowed(build("", '<w:wordWrap w:val="0"/>'))).toBe(true);
    expect(isHangulBreakAllowed(build('<w:wordWrap w:val="1"/>', '<w:wordWrap w:val="0"/>'))).toBe(false);
    expect(isHangulBreakAllowed(build(""))).toBe(false);
  });
});

describe("fitLineHeights", () => {
  // jsdom에는 배치가 없어 글꼴 높이는 처음 값(1.15, 한중일 1) - 한중일 글에만 1.3배가 든다
  function fit(html: string) {
    const root = document.createElement("div");
    root.innerHTML = html;
    document.body.append(root);
    fitLineHeights(root);
    return { root, p: root.querySelector("p") as HTMLElement, spans: [...root.querySelectorAll<HTMLElement>("span")] };
  }

  it("takes the size, font and line of the longest text", () => {
    const { p, root } = fit('<p><span style="font-size: 13px; font-family: Malgun Gothic">한글 본문</span><span style="font-size: 20px; font-family: Arial">A</span></p>');
    expect([p.style.fontSize, p.style.getPropertyValue("--ov-line")]).toEqual(["13px", "1.300"]);
    expect(root.children).toHaveLength(1); // 재는 자는 걷는다
  });

  it("keeps the size of text that used to inherit it", () => {
    const { p, spans } = fit('<div style="font-size: 14px"><p><span>Body</span><span style="font-size: 9px">a longer small note</span></p></div>');
    expect(p.style.fontSize).toBe("9px");
    expect(getComputedStyle(spans[0]).fontSize).toBe("14px");
  });

  it("raises only the Korean text of an English paragraph", () => {
    const { p, spans } = fit('<p style="font-family: Arial; font-size: 12px"><span>The operator follows this </span><span>작업표준서</span></p>');
    expect(p.style.getPropertyValue("--ov-line")).toBe("1.150");
    expect(spans.map((span) => span.style.lineHeight)).toEqual(["", "1.3"]);
  });

  it("gives a blank paragraph the size of its paragraph mark", () => {
    const { p } = fit('<p style="font-size: 14px"><span id="sopablank_3_0"></span></p>');
    expect(p.style.fontSize).toBe("2px"); // 1.5pt
    expect(p.childElementCount).toBe(0);
  });
});
