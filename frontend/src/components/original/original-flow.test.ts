import { afterEach, describe, expect, it } from "vitest";

import type { FlowPlan, FlowSection } from "@/lib/original-flow-model";
import { buildBandPaper, buildPageToken, joinSheets, listBands } from "./original-flow";

afterEach(() => document.body.replaceChildren());

const NO_BANDS: FlowSection["bands"] = { firstHeader: null, header: null, footer: null, firstFooter: null };
const section = (page: number, lastPage: number, more: Partial<FlowSection> = {}): FlowSection => ({ page, lastPage, isContinuous: false, bands: NO_BANDS, hasCover: false, isCentered: false, ...more });

/** 그리개가 구역마다 그린 종이 - bands는 맨 앞에 덧붙인 구역들이다 */
function draw(papers: { html: string; width?: number; notes?: string }[], bands: { kind: "header" | "footer"; html: string }[] = []): HTMLElement {
  const root = document.createElement("div");
  const paper = (html: string, width: number) => `<section class="sopa-ov" style="width: ${width}pt; min-height: 842pt; padding: 72pt">${html}</section>`;
  root.innerHTML = `<div class="sopa-ov-wrapper">${bands.map(({ kind, html }, index) => paper(`<${kind}>${html}</${kind}><article><p><span id="sopaband_${index}"></span></p></article>`, 595)).join("")}${papers
    .map(({ html, width = 595, notes = "" }) => paper(`<article>${html}</article>${notes}`, width))
    .join("")}</div>`;
  document.body.append(root);
  return root;
}
const sheets = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".sopa-ov-wrapper > section.sopa-ov")];
const texts = (root: HTMLElement) => sheets(root).map((one) => (one.textContent ?? "").trim());

describe("joinSheets", () => {
  it("joins sections of the same width into one sheet and keeps a wider one apart", () => {
    const root = draw([{ html: "<p>One</p>" }, { html: "<p>Two</p>" }, { html: "<p>Wide</p>", width: 842 }, { html: "<p>Three</p>" }]);
    const plan: FlowPlan = { sections: [section(1, 1), section(2, 2), section(3, 3), section(4, 4)], bands: [], pages: 4 };

    joinSheets(root, plan);

    expect(texts(root)).toEqual(["OneTwo", "Wide", "Three"]);
    expect(sheets(root).map((one) => one.style.minHeight)).toEqual(["", "", ""]);
    expect([...sheets(root)[0].querySelectorAll<HTMLElement>("[data-page]")].map((el) => el.dataset.page)).toEqual(["2"]);
  });

  it("shows no page number when the pages are not known", () => {
    const root = draw([{ html: "<p>One</p>" }, { html: "<p>Two</p>" }]);
    joinSheets(root, { sections: [section(1, 1), section(2, 2)], bands: [], pages: 0 });
    expect(root.querySelectorAll("[data-page]")).toHaveLength(0);
    expect(root.querySelectorAll(".sopa-ov-break")).toHaveLength(1);
  });

  it("puts the header at the start and the footer at the end once, with the page they stand on", () => {
    const token = `${buildPageToken("PAGE", "9")} / ${buildPageToken("NUMPAGES", "9")}`;
    const root = draw([{ html: "<p>One</p>" }, { html: "<p>Two</p>" }], [{ kind: "header", html: `<p>Head ${token}</p>` }, { kind: "footer", html: `<p>Foot ${token}</p>` }]);
    const bands = { ...NO_BANDS, header: 0, footer: 1 };

    joinSheets(root, { sections: [section(1, 2, { bands }), section(3, 4, { bands })], bands: ["header", "footer"], pages: 4 });

    expect(texts(root)).toEqual(["Head 1 / 4OneTwoFoot 4 / 4"]);
  });

  it("falls back to the saved page text when the pages are not known", () => {
    const root = draw([{ html: "<p>One</p>" }], [{ kind: "header", html: `<p>Head ${buildPageToken("PAGE", "7")}</p>` }]);
    joinSheets(root, { sections: [section(1, 1, { bands: { ...NO_BANDS, header: 0 } })], bands: ["header"], pages: 0 });
    expect(texts(root)).toEqual(["Head 7One"]);
  });

  it("keeps the cover on its own full-height sheet", () => {
    const root = draw([{ html: '<p>Cover<span id="sopabreak_2_1"></span></p><p>Body</p>' }]);
    joinSheets(root, { sections: [section(1, 2, { hasCover: true })], bands: [], pages: 2 });
    expect(texts(root)).toEqual(["Cover", "Body"]);
    expect(sheets(root).map((one) => one.style.minHeight)).toEqual(["842pt", ""]);
  });

  it("draws a line where someone broke the page and drops one left at the end", () => {
    const root = draw([{ html: '<p>One<span id="sopabreak_2_1"></span></p><p>Two<span id="sopabreak_3_2"></span></p>' }]);
    joinSheets(root, { sections: [section(1, 3)], bands: [], pages: 0 });
    const lines = [...root.querySelectorAll(".sopa-ov-break")];
    expect(lines).toHaveLength(1);
    expect(lines[0].previousElementSibling?.textContent).toBe("One");
  });
});

describe("header and footer box", () => {
  it("lists what the section has and draws one without its trailing blank paragraph", () => {
    const root = draw([{ html: "<p>One</p>" }], [{ kind: "header", html: `<table><tbody><tr><td>${buildPageToken("PAGE", "1")}</td></tr></tbody></table><p></p>` }, { kind: "footer", html: "<p>Foot</p>" }]);
    joinSheets(root, { sections: [section(1, 3, { bands: { ...NO_BANDS, header: 0, footer: 1 } })], bands: ["header", "footer"], pages: 3 });

    const value = root.querySelector("article")?.getAttribute("data-ov-bands") ?? "";
    const listed = listBands(root, value);

    expect(listed.map((one) => one.slot)).toEqual(["header", "footer"]);
    const paper = buildBandPaper(listed[0].source, 2, 3);
    expect(paper.textContent).toBe("2");
    expect(paper.querySelectorAll("header > p")).toHaveLength(0);
    expect(listBands(root, "")).toEqual([]);
  });
});
