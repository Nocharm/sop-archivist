// 그린 원본을 쪽 없이 이어 붙인다(사용자 결정 2026-12-30) - 폭이 같은 구역은 한 종이로 잇고, 가로 쪽처럼 폭이 바뀌는 곳과 표지 뒤에서만 새 종이를 시작한다.
// 사람이 넣은 쪽 나눔은 점선, Word가 저장해 둔 쪽 경계는 왼쪽 여백의 번호로 남긴다(번호는 믿을 수 있을 때만 - lib/original-flow-model.ts planFlow).
// 머리말은 문서 처음에, 꼬리말은 끝에 한 번. 구역에서 달라지면 그 자리에 옅게. 화면에 안 보일 때 보는 사본은 숨긴 칸(BAND_STORE_CLASS)에 두고 original-bands.tsx가 읽는다.

import { BAND_MARK, BREAK_MARK, LEAD_BREAK_MARK, PAGE_MARK, type BandSlot, type FlowPlan, type FlowSection } from "@/lib/original-flow-model";
import { readCssLength } from "@/lib/original-page-model";

const PAPER = "section.sopa-ov";
/** 새 쪽 번호가 달린 자리 - 여백 번호와 점선. 믿을 수 있는 쪽 번호가 있으면 data-page */
export const PAGE_ATTR = "data-page";
const CUE_CLASS = "sopa-ov-pagecue";
const BREAK_CLASS = "sopa-ov-break";
const MID_BAND_CLASS = "sopa-ov-band-mid";
const NOTES_CLASS = "sopa-ov-notes";
const BAND_STORE_CLASS = "sopa-ov-bands";
/** 구역 본문(article)에 그 구역의 머리말 · 꼬리말 차례(JSON FlowSection.bands) */
export const BANDS_ATTR = "data-ov-bands";
/** 각주 참조에 심는 책갈피 이름 */
export const NOTE_MARK = "sopanote_";
/** 머리 반복 줄 / 굴리는 동안 위에 붙는 것 */
export const HEAD_ROW_CLASS = "sopa-ov-head-row";
const PINNED_CLASS = "is-ov-pinned";
/** 이보다 높은 머리 줄은 붙이지 않는다(px) - 좁은 판에서 볼 자리를 다 가린다 */
const PINNED_LIMIT_PX = 160;
/** 머리말 · 꼬리말이 없는 쪽의 여백(px) */
const BARE_MARGIN_PX = 48;
/** 폭이 이만큼(px, 약 1mm) 안에서 다르면 같은 종이로 잇는다 */
const SAME_WIDTH_PX = 4;

/** 쪽 번호 필드 자리 - 이름 뒤는 파일에 저장된 결과 */
const TOKEN_RE = /⟦(PAGE|NUMPAGES)\|([^⟧]*)⟧/g;
export const buildPageToken = (name: "PAGE" | "NUMPAGES", saved: string) => `⟦${name}|${saved.replaceAll(/[⟦⟧|]/g, "")}⟧`;

const FILLED = "img, svg, canvas, table, .sopa-ov-drawing, .sopa-ov-unrenderable";
const isFilled = (part: ParentNode & Node) => (part.textContent ?? "").trim() !== "" || part.querySelector(FILLED) !== null;
const listPapers = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(PAPER)];
const pickKid = (el: HTMLElement, tag: string) => [...el.children].find((child) => child.tagName === tag) as HTMLElement | undefined;

/** 쪽 번호 자리를 채운다 - 믿을 수 없으면(total 0) 파일에 저장된 글 그대로 */
export function fillPageTokens(band: HTMLElement, page: number, total: number): void {
  const walker = band.ownerDocument.createTreeWalker(band, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    if (text.includes("⟦")) node.nodeValue = text.replaceAll(TOKEN_RE, (_, name: string, saved: string) => (total === 0 ? saved : String(name === "PAGE" ? page : total)));
  }
}

function cloneWithoutIds(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const withId of copy.querySelectorAll("[id]")) withId.removeAttribute("id");
  return copy;
}

function buildMark(doc: Document, tag: "div" | "span", className: string, page: number): HTMLElement {
  const el = doc.createElement(tag);
  el.className = className;
  if (page > 0) el.setAttribute(PAGE_ATTR, String(page));
  return el;
}

/** 나눔 책갈피를 점선으로 - 문단의 처음 · 끝이면 문단 밖에, 글 가운데면 그 자리에. 나눔뿐인 문단은 지운다 */
function drawBreaks(root: HTMLElement, isNumbered: boolean): void {
  const doc = root.ownerDocument;
  for (const mark of root.querySelectorAll<HTMLElement>(`span[id^="${BREAK_MARK}"]`)) {
    const isLead = mark.id.startsWith(LEAD_BREAK_MARK);
    const page = Number(mark.id.slice((isLead ? LEAD_BREAK_MARK : BREAK_MARK).length).split("_", 1)[0]);
    const p = mark.closest("p");
    if (p === null) {
      mark.remove();
      continue;
    }
    const line = (tag: "div" | "span") => {
      const el = buildMark(doc, tag, BREAK_CLASS, isNumbered ? page : 0);
      el.dataset.ovFrom = String(page);
      return el;
    };
    const range = doc.createRange();
    range.selectNodeContents(p);
    range.setEndBefore(mark);
    const hasBefore = !isLead && isFilled(range.cloneContents());
    range.selectNodeContents(p);
    range.setStartAfter(mark);
    const hasAfter = isFilled(range.cloneContents());
    if (hasBefore && hasAfter) {
      mark.replaceWith(line("span"));
      continue;
    }
    mark.remove();
    if (hasBefore) {
      let last: Element = p; // 같은 문단 끝의 앞선 나눔 뒤에
      while (last.nextElementSibling?.classList.contains(BREAK_CLASS)) last = last.nextElementSibling;
      last.after(line("div"));
    } else p.before(line("div"));
    if (!isLead && !hasBefore && !hasAfter && p.querySelector("[id]") === null && !/-num-\d/.test(p.className)) p.remove();
  }
}

/** 저장된 쪽 경계의 책갈피를 여백 번호로 - 글에 매달려 배율 · 줄바꿈이 바뀌어도 그 줄에 선다 */
function drawPageCues(root: HTMLElement, isNumbered: boolean): void {
  for (const mark of root.querySelectorAll<HTMLElement>(`span[id^="${PAGE_MARK}"]`)) {
    if (isNumbered) mark.replaceWith(buildMark(root.ownerDocument, "span", CUE_CLASS, Number(mark.id.slice(PAGE_MARK.length).split("_", 1)[0])));
    else mark.remove();
  }
}

/** 각주를 문서 끝의 목록 하나로 - 그리개는 구역마다 1부터 다시 센다. 번호에 올리면 그 각주 글이 뜬다(data-tip). 미주 목록은 그 뒤에 */
function gatherNotes(root: HTMLElement): HTMLElement[] {
  const doc = root.ownerDocument;
  const all = doc.createElement("ol");
  all.className = NOTES_CLASS;
  const rest: HTMLElement[] = [];
  for (const paper of listPapers(root)) {
    const refs = [...paper.querySelectorAll(`span[id^="${NOTE_MARK}"]`)];
    const lists = [...paper.querySelectorAll<HTMLElement>(":scope > ol")];
    const own = refs.length > 0 ? lists.shift() : undefined;
    const items = [...(own?.children ?? [])] as HTMLElement[];
    for (const ref of refs) {
      // 그리개는 글자 모양이 걸린 참조를 두 번 세기도 한다 - 차례가 아니라 적힌 번호로 짝짓는다
      let run = ref.nextElementSibling;
      while (run !== null && (run.textContent ?? "") === "") run = run.nextElementSibling; // 쪽 번호 표시가 사이에 낄 수 있다
      const sup = [...(run?.querySelectorAll<HTMLElement>("sup") ?? [])].find((one) => one.dataset.tip === undefined);
      const item = items[Number(sup?.textContent) - 1];
      if (sup && item !== undefined) {
        all.append(item);
        sup.textContent = String(all.childElementCount);
        sup.dataset.tip = (item.textContent ?? "").trim();
      }
      ref.remove();
    }
    // 짝을 못 찾은 각주도 글은 남긴다(두 번 센 것만 버린다)
    if (own !== undefined) all.append(...[...own.children].filter((item) => ![...all.children].some((one) => one.isEqualNode(item))));
    own?.remove();
    for (const list of lists) {
      list.classList.add(NOTES_CLASS);
      list.remove();
      rest.push(list);
    }
  }
  return [...(all.childElementCount > 0 ? [all] : []), ...rest];
}

/** 덧붙인 구역에 그린 머리말 · 꼬리말을 거둬 숨긴 칸에 사본을 두고, 원래 것을 돌려준다 */
function collectBands(root: HTMLElement, plan: FlowPlan): (HTMLElement | null)[] {
  const store = root.ownerDocument.createElement("div");
  store.className = BAND_STORE_CLASS;
  store.hidden = true;
  const bands = plan.bands.map((kind, index) => {
    const paper = root.querySelector(`span[id="${BAND_MARK}${index}"]`)?.closest<HTMLElement>(PAPER) ?? null;
    if (paper === null) return null;
    const band = pickKid(paper, kind === "header" ? "HEADER" : "FOOTER") ?? null;
    if (band !== null) {
      const slot = root.ownerDocument.createElement("div");
      slot.dataset.ovBand = String(index);
      Object.assign(slot.dataset, { width: String(readCssLength(paper.style.width)), left: String(readPad(paper, "Left")), right: String(readPad(paper, "Right")) });
      slot.append(cloneWithoutIds(band));
      store.append(slot);
    }
    paper.remove();
    return band;
  });
  if (store.childElementCount > 0) root.append(store);
  return bands;
}

const readPad = (paper: HTMLElement, side: "Left" | "Right") => readCssLength(paper.style[`padding${side}`]) || 0;

/** 머리말 · 꼬리말이 없는 종이 끝의 여백은 줄인다 - 이어 보는데 빈자리가 크지 않게 */
function trimMargin(paper: HTMLElement, side: "Top" | "Bottom"): void {
  if (readCssLength(paper.style[`padding${side}`]) > BARE_MARGIN_PX) paper.style[`padding${side}`] = `${BARE_MARGIN_PX}px`;
}

const SLOTS: readonly BandSlot[] = ["firstHeader", "header", "evenHeader", "footer", "evenFooter", "firstFooter"];

/** 그 자리의 머리말이 실제로 서는 쪽 - 첫 쪽의 것은 구역의 첫 쪽, 짝수 쪽의 것은 짝수 */
const readBandPage = (slot: BandSlot, start: number, page: number) => (slot.startsWith("first") ? start : slot.startsWith("even") ? page + (page % 2) : page);

/** 한 종이에 이어 갈 덩이 - 구역 하나, 표지가 있는 첫 구역은 둘 */
type Piece = { paper: HTMLElement; article: HTMLElement; section: FlowSection; header: number | null; footer: number | null; page: number; lastPage: number; isContinuous: boolean; isCover: boolean };

function listPieces(root: HTMLElement, plan: FlowPlan): Piece[] {
  return listPapers(root).flatMap((paper, index) => {
    const section = plan.sections[Math.min(index, plan.sections.length - 1)];
    const article = pickKid(paper, "ARTICLE");
    if (article === undefined || section === undefined) return [];
    const { bands, page, lastPage, isContinuous } = section;
    const whole: Piece = { paper, article, section, header: bands.header ?? bands.evenHeader ?? bands.firstHeader, footer: bands.footer ?? bands.evenFooter ?? bands.firstFooter, page, lastPage, isContinuous, isCover: false };
    if (index > 0) return [whole];
    if (!section.hasCover) return [whole];
    const cover: Piece = { ...whole, header: bands.firstHeader, footer: bands.firstFooter, lastPage: 1, isCover: true };
    const cut = [...article.children].find((child): child is HTMLElement => child instanceof HTMLElement && child.dataset.ovFrom === "2");
    if (cut === undefined) {
      const next = plan.sections[1];
      // 나눔이 없으면 표지가 어디까지인지 모른다 - 첫 쪽 머리말을 문서 처음에 두고 그냥 잇는다
      return next !== undefined && !next.isContinuous && next.page === 2 ? [cover] : [{ ...whole, header: bands.firstHeader ?? whole.header }];
    }
    const rest = paper.cloneNode(false) as HTMLElement;
    const restArticle = article.cloneNode(false) as HTMLElement;
    for (let next = cut.nextSibling; next !== null; next = cut.nextSibling) restArticle.append(next);
    cut.remove();
    rest.append(restArticle);
    paper.after(rest);
    return [cover, { ...whole, paper: rest, article: restArticle, page: 2, isContinuous: false }];
  });
}

/** 종이 처음 · 끝의 점선과 바로 이어진 점선(빈 쪽)을 거둔다 */
function tidyBreaks(paper: HTMLElement): void {
  const flow = [...paper.children].flatMap((child) => (child.tagName === "ARTICLE" ? [...child.children] : [child])).filter((el) => !el.classList.contains(CUE_CLASS));
  const isLine = (el: Element | undefined) => el?.classList.contains(BREAK_CLASS) === true;
  const isEdge = (el: Element | undefined) => el === undefined || (/^(?:HEADER|FOOTER)$/.test(el.tagName) && !el.classList.contains(MID_BAND_CLASS));
  flow.forEach((el, index) => {
    if (!isLine(el)) return;
    const ahead = flow.slice(0, index).findLast((one) => one.isConnected);
    if (isEdge(ahead) || isEdge(flow[index + 1]) || isLine(flow[index + 1])) el.remove();
  });
}

/** 그린 구역들을 이어 붙인다. 글꼴 · 줄 높이를 맞춘 뒤, 탭을 맞추기 전에 부른다 */
export function joinSheets(root: HTMLElement, plan: FlowPlan): void {
  const doc = root.ownerDocument;
  const total = plan.pages;
  const bands = collectBands(root, plan);
  drawBreaks(root, total > 0);
  drawPageCues(root, total > 0);
  const notes = gatherNotes(root);
  const shown = new Set<number>();
  const take = (index: number, page: number): HTMLElement | null => {
    const band = bands[index] ?? null;
    if (band === null) return null;
    const el = shown.has(index) ? cloneWithoutIds(root.querySelector<HTMLElement>(`[data-ov-band="${index}"] > *`) ?? band) : band;
    shown.add(index);
    fillPageTokens(el, page, total);
    return el;
  };

  const pieces = listPieces(root, plan);
  let sheet: HTMLElement | null = null;
  pieces.forEach((piece, at) => {
    const prev = pieces[at - 1];
    const { paper, article } = piece;
    const isNew = sheet === null || prev.isCover || Math.abs(readCssLength(sheet.style.width) - readCssLength(paper.style.width)) > SAME_WIDTH_PX;
    if (sheet !== null && prev.footer !== null && prev.footer !== piece.footer && !shown.has(prev.footer)) {
      const footer = take(prev.footer, prev.lastPage);
      footer?.classList.toggle(MID_BAND_CLASS, !isNew);
      if (footer) sheet.append(footer);
    }
    if (sheet !== null && isNew && !prev.isCover && pickKid(sheet, "FOOTER") === undefined) trimMargin(sheet, "Bottom");
    article.setAttribute(BANDS_ATTR, plan.bands.length === 0 ? "" : JSON.stringify({ ...piece.section.bands, page: piece.section.page }));
    if (piece.section.isCentered && piece.isCover) article.style.margin = "auto 0";
    // 첫 쪽 가운데의 연속 구역 - 그 쪽에는 첫 쪽 머리말만 있다. 남은 머리말은 끝에 placeRest가 처음으로 옮긴다
    const isFirstPage = piece.isContinuous && prev !== undefined && prev.section.bands.firstHeader !== null && piece.page === prev.page;
    const header = piece.header === null || shown.has(piece.header) || isFirstPage ? null : take(piece.header, piece.page);
    if (sheet === null || isNew) {
      sheet = paper;
      // 표지만 종이 높이를 지킨다 - 나머지는 글이 끝나는 데서 종이도 끝난다
      if (!piece.isCover) paper.style.minHeight = "";
      if (header) paper.prepend(header);
      else if (!piece.isCover) trimMargin(paper, "Top");
      if (at > 0 && total > 0) article.prepend(buildMark(doc, "span", CUE_CLASS, piece.page));
      return;
    }
    if (!piece.isContinuous) sheet.append(buildMark(doc, "div", BREAK_CLASS, total > 0 ? piece.page : 0));
    if (header) {
      trimBlank(header);
      header.classList.add(MID_BAND_CLASS);
      sheet.append(header);
    }
    for (const side of ["Left", "Right"] as const) {
      const gap = readPad(paper, side) - readPad(sheet, side);
      if (Math.abs(gap) >= 1) article.style[`margin${side}`] = `${gap}px`;
    }
    sheet.append(article);
    paper.remove();
  });
  const last = pieces.at(-1);
  const end = sheet as HTMLElement | null;
  if (last === undefined || end === null) return;
  end.append(...notes);
  // 아직 자리가 없는 것(첫 쪽 · 짝수 쪽을 따로 둔 문서의 나머지) - 머리말은 그 구역 처음에, 꼬리말은 끝에 옅게. 그 안의 줄도 고르면 칠해지게 원래 요소를 둔다
  plan.bands.forEach((kind, index) => {
    if (shown.has(index) || index === last.footer) return;
    const uses = (piece: Piece) => SLOTS.some((slot) => piece.section.bands[slot] === index);
    const piece = kind === "header" ? (pieces.find((one) => uses(one) && !one.isCover) ?? pieces.find(uses)) : pieces.findLast(uses);
    const slot = SLOTS.find((one) => piece?.section.bands[one] === index);
    const band = piece === undefined || slot === undefined ? null : take(index, readBandPage(slot, piece.section.page, piece.section.page + (piece.section.bands.firstHeader === null ? 0 : 1)));
    if (piece === undefined || band === null) return;
    trimBlank(band);
    band.classList.add(MID_BAND_CLASS);
    if (kind === "header") piece.article.before(band);
    else if (piece === last) end.append(band);
    else piece.article.after(band);
  });
  const footer = last.footer === null ? null : take(last.footer, last.lastPage);
  if (footer) end.append(footer);
  else if (!last.isCover) trimMargin(end, "Bottom");
  for (const paper of listPapers(root)) tidyBreaks(paper);
}

/** 위에 붙은 머리 줄이 이 자리를 가리는 높이(px) - 같은 표의 본문 줄만 */
export function readPinnedCover(el: HTMLElement): number {
  if (el.closest(`tr.${PINNED_CLASS}`) !== null || el.closest("tr") === null) return 0;
  return [...(el.closest("table")?.querySelectorAll(`tr.${PINNED_CLASS}`) ?? [])].reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
}

/** 붙은 머리 줄 안의 자리를 문서에서의 제자리로 잰다 - 붙어 있는 동안의 좌표로는 늘 화면 안이다 */
export function readRestRect(el: HTMLElement): DOMRect {
  const row = el.closest<HTMLElement>(`tr.${PINNED_CLASS}`);
  if (row !== null) row.style.position = "static";
  const rect = el.getBoundingClientRect();
  if (row !== null) row.style.position = "";
  return rect;
}

/** 머리 반복 줄은 굴리는 동안 위에 붙는다 - 줄이 여럿이면 앞줄 높이만큼 아래에. 잰 값이라 글꼴 · 줄 높이를 맞춘 뒤에 부른다 */
export function pinHeadRows(root: HTMLElement): void {
  const tables = new Set([...root.querySelectorAll(`tr.${HEAD_ROW_CLASS}`)].map((row) => row.closest("table") as HTMLTableElement));
  const plans = [...tables].map((table) => {
    const rows = [...table.querySelectorAll<HTMLElement>(":scope > tr, :scope > tbody > tr, :scope > thead > tr")];
    const heads = rows.slice(0, Math.max(0, rows.findIndex((row) => !row.classList.contains(HEAD_ROW_CLASS))));
    let top = 0;
    const tops = heads.map((row) => (top += row.offsetHeight) - row.offsetHeight);
    return { heads, tops, height: top };
  });
  for (const { heads, tops, height } of plans) {
    if (height > PINNED_LIMIT_PX) continue;
    heads.forEach((row, index) => {
      row.classList.add(PINNED_CLASS);
      row.style.top = `${tops[index]}px`;
    });
  }
}

/** 그 구역(BANDS_ATTR 값)의 머리말 · 꼬리말들 - 보일 차례대로, 그려 둔 것만. page는 지금 보는 쪽 */
export function listBands(root: ShadowRoot | HTMLElement, value: string, page: number): { slot: BandSlot; source: HTMLElement; page: number }[] {
  if (value === "") return [];
  const bands = JSON.parse(value) as FlowSection["bands"] & { page: number };
  return SLOTS.flatMap((slot) => {
    const source = bands[slot] === null ? null : root.querySelector<HTMLElement>(`.${BAND_STORE_CLASS} > [data-ov-band="${bands[slot]}"]`);
    return source === null ? [] : [{ slot, source, page: readBandPage(slot, bands.page, page) }];
  });
}

/** 끝의 빈 문단을 뺀다 - 표로 만든 머리말 뒤에 Word가 늘 하나 둔다 */
function trimBlank(band: HTMLElement): void {
  for (let last = band.lastElementChild; last !== null && band.childElementCount > 1 && last.tagName === "P" && !isFilled(last); last = band.lastElementChild) last.remove();
}

/** 숨긴 칸의 사본으로 머리말(꼬리말) 하나만 든 종이를 짓는다 */
export function buildBandPaper(source: HTMLElement, page: number, total: number): HTMLElement {
  const doc = source.ownerDocument;
  const band = source.firstElementChild?.cloneNode(true) as HTMLElement;
  band.style.margin = "0";
  band.style.minHeight = "0";
  trimBlank(band);
  fillPageTokens(band, page, total);
  const paper = doc.createElement("section");
  paper.className = "sopa-ov";
  // 종이의 좌우 여백까지 - 여백으로 나간 표 · 로고가 잘리지 않게
  Object.assign(paper.style, { width: `${source.dataset.width}px`, paddingLeft: `${source.dataset.left}px`, paddingRight: `${source.dataset.right}px`, margin: "0 auto", boxShadow: "none" });
  paper.append(band);
  const wrapper = doc.createElement("div");
  wrapper.className = "sopa-ov-wrapper";
  wrapper.style.padding = "8px 0";
  wrapper.append(paper);
  const body = doc.createElement("div");
  body.append(wrapper);
  return body;
}

export const FLOW_CSS = `
/* 넘침은 자르되 굴리는 칸은 만들지 않는다 - hidden이면 표의 머리 줄이 위에 붙지 못한다 */
${PAPER} { overflow: clip; }
${PAPER} > article { column-count: auto !important; }
${PAPER} > article:not(:last-of-type) { margin-bottom: 0; }
.${BREAK_CLASS} { display: block; height: 0; margin: 14px 0; border-top: 1px dashed var(--sheet-line-medium); text-indent: 0; }
/* 쪽 번호 - 왼쪽 여백에 제 크기로(종이 배율을 되돌린다) */
.${CUE_CLASS} { position: absolute; left: 0; width: 0; height: 0; }
.${CUE_CLASS}[${PAGE_ATTR}]::before, .${BREAK_CLASS}[${PAGE_ATTR}]::before { content: attr(${PAGE_ATTR}); position: absolute; left: 0; min-width: 18px; padding: 0 3px 0 5px; border-top: 1px solid var(--sheet-line-medium); color: var(--sheet-ink); font: 500 10px / 14px var(--font-mono); letter-spacing: 0; text-indent: 0; text-align: left; white-space: nowrap; opacity: 0.6; pointer-events: none; zoom: calc(1 / var(--ov-zoom, 1)); }
.${BREAK_CLASS}[${PAGE_ATTR}]::before { margin-top: -1px; }
/* 글 가운데 낀 머리말 · 꼬리말 - 본문이 아님을 위아래 가는 줄과 흐린 글로 */
.${MID_BAND_CLASS} { margin: 0 0 14px !important; min-height: 0 !important; padding: 6px 0; border-block: 1px solid var(--sheet-line-thin); opacity: 0.7; }
footer.${MID_BAND_CLASS} { margin: 14px 0 0 !important; }
.${NOTES_CLASS} { margin: 20px 0 0; padding-top: 8px; border-top: 1px solid var(--sheet-line-thin); }
sup[data-tip] { cursor: help; }
tr.${PINNED_CLASS} { position: sticky; z-index: 2; background-color: var(--ov-paper); box-shadow: 0 1px 0 var(--sheet-line-medium), 0 -1px 0 var(--sheet-line-medium); }
`;
