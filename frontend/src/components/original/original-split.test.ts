import { afterEach, describe, expect, it } from "vitest";

import { findMarkTargets } from "@/lib/original-target";

import { carryMergedCells, clampRowSpans, cutParagraph, findNodeStart } from "./original-split";

afterEach(() => document.body.replaceChildren());

function build(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

describe("cutParagraph", () => {
  it("cuts inside a run and keeps marks and the number on the first piece", () => {
    const root = build('<p data-ov-num="1. "><span id="sopa_1"></span><span id="run1" style="color: red">first second</span><b>third</b></p>');
    const p = root.querySelector("p") as HTMLElement;
    const text = root.querySelector("#run1")?.firstChild as Text;

    const rest = cutParagraph(p, text, 6);
    p.after(rest);

    expect([p.textContent, rest.textContent]).toEqual(["first ", "secondthird"]);
    expect(rest.querySelector("span")?.style.color).toBe("red");
    expect([rest.dataset.ovNum, root.querySelectorAll("#run1").length]).toEqual([undefined, 1]);
    expect(findMarkTargets(root, { id: "sopa_1", paint: "p", exact: true })).toEqual([p, rest]);
  });

  it("keeps three pieces of one paragraph together", () => {
    const root = build("<p>one two three</p>");
    const p = root.querySelector("p") as HTMLElement;
    const second = cutParagraph(p, p.firstChild as Text, 4);
    p.after(second);
    second.after(cutParagraph(second, second.firstChild as Text, 4));
    const pieces = [...root.querySelectorAll("p")];
    expect(pieces.map((piece) => piece.textContent)).toEqual(["one ", "two ", "three"]);
    expect(new Set(pieces.map((piece) => piece.getAttribute("data-ov-part"))).size).toBe(1);
  });
});

describe("findNodeStart", () => {
  it("takes the wrappers and the footnote mark along with the text", () => {
    const root = build('<p><span>abc</span><span id="sopanote_5"></span><span><sup>1</sup></span><span>tail</span></p>');
    const p = root.querySelector("p") as HTMLElement;
    const { node, offset } = findNodeStart(p, root.querySelector("sup")?.firstChild as Text);
    const rest = cutParagraph(p, node, offset);
    expect([p.innerHTML, rest.innerHTML]).toEqual(["<span>abc</span>", '<span id="sopanote_5"></span><span><sup>1</sup></span><span>tail</span>']);
  });
});

describe("carryMergedCells", () => {
  const rowsOf = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>("tr")];

  it("continues a merged cell in the first row of the next page", () => {
    const root = build(`<table>
      <tr><td colspan="2">a</td><td rowspan="3">merged</td><td>b</td></tr>
      <tr><td>c</td><td>d</td><td style="display: none"></td><td>e</td></tr>
      <tr><td>f</td><td>g</td><td style="display: none"></td><td>h</td></tr></table>`);
    const rows = rowsOf(root);

    carryMergedCells(rows, 1);

    const [first, second] = [rows[0].children[1], rows[1].children[2]] as HTMLTableCellElement[];
    expect([first.rowSpan, second.rowSpan, second.style.display]).toEqual([1, 2, ""]);
    expect((rows[2].children[2] as HTMLElement).style.display).toBe("none");
    expect(first.getAttribute("data-ov-part")).toBe(second.getAttribute("data-ov-part"));
  });

  it("leaves a merge that ends at the cut alone", () => {
    const root = build('<table><tr><td rowspan="2">m</td></tr><tr><td style="display: none"></td></tr><tr><td>x</td></tr></table>');
    carryMergedCells(rowsOf(root), 2);
    expect((root.querySelector("td") as HTMLTableCellElement).rowSpan).toBe(2);
  });

  it("keeps a repeated header's merged cells inside the header", () => {
    const root = build('<table><tr><td rowspan="4">h</td></tr><tr><td>i</td></tr></table>');
    clampRowSpans(rowsOf(root));
    expect((root.querySelector("td") as HTMLTableCellElement).rowSpan).toBe(2);
  });
});
