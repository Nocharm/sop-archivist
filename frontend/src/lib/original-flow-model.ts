// 원본을 쪽 없이 이어 보기(사용자 결정 2026-12-30)의 계획 - 본문 XML을 문서 차례로 한 번 훑어 쪽 나눔을 표지로 바꾸고, 구역 · 머리말 · 꼬리말을 읽는다.
// 그리개(docx-preview)는 쪽 나눔에서 문단을 둘로 갈라 그린다 - 나눔을 모두 빼고 그 자리에 책갈피만 남기면 문단 하나가 요소 하나로 남는다.
// 쪽 번호는 Word가 저장해 둔 나눔(w:lastRenderedPageBreak)과 사람이 넣은 나눔으로 세고, 문서에 저장된 쪽 수와 맞을 때만 믿는다.
// 그린 뒤 종이를 잇는 일은 components/original/original-flow.ts.

import { DRAWING_MARK_PREFIX } from "@/lib/original-drawing-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** 사람이 넣은 쪽 나눔(가름 줄) - 뒤에 `<새 쪽 번호>_<차례>`. lead = 문단 속성이 시킨 나눔이라 늘 문단 앞이다 */
export const BREAK_MARK = "sopabreak_";
export const LEAD_BREAK_MARK = `${BREAK_MARK}lead_`;
/** Word가 저장해 둔 쪽 경계 - 뒤에 새 쪽 번호 */
export const PAGE_MARK = "sopapage_";
/** 머리말 · 꼬리말 하나를 그리는 덧붙인 구역 - 뒤에 bands의 차례 */
export const BAND_MARK = "sopaband_";

/** 머리말 · 꼬리말 자리 - 첫 쪽 · 짝수 쪽의 것은 문서가 따로 둘 때만 */
export type BandSlot = "firstHeader" | "header" | "evenHeader" | "footer" | "evenFooter" | "firstFooter";

export interface FlowSection {
  /** 구역이 시작하는 쪽과 끝나는 쪽 */
  page: number;
  lastPage: number;
  /** 새 쪽에서 시작하지 않고 앞 글에 바로 이어진다 */
  isContinuous: boolean;
  /** bands의 차례 - 없거나 빈 것은 null. first*는 첫 쪽만 다르게 둔 구역에만 */
  bands: Record<BandSlot, number | null>;
  /** 첫 쪽을 따로 꾸민 구역(첫 쪽만 다른 머리말 · 세로 가운데) - 첫 구역이면 표지를 제 종이로 둔다 */
  hasCover: boolean;
  isCentered: boolean;
}

export interface FlowPlan {
  sections: FlowSection[];
  bands: ("header" | "footer")[];
  /** 전체 쪽 수 - 믿을 수 없으면 0(쪽 번호를 보이지 않는다) */
  pages: number;
}

export interface FlowInput {
  /** 앞에서 쪽을 나누는 문단들(문단 속성 · 스타일의 pageBreakBefore) */
  startsPage: ReadonlySet<Element>;
  /** 머리말 · 꼬리말 관계 id → 내용의 서명(같으면 같은 머리말). 빈 것 · 없는 것은 null */
  readBand: (relId: string) => string | null;
  /** 짝수 쪽 머리말 · 꼬리말을 따로 둔 문서인가(settings.xml evenAndOddHeaders) */
  hasEvenBands?: boolean;
  /** 문서에 저장된 쪽 수(docProps/app.xml Pages) */
  savedPages: number | null;
}

/** tail = 마지막 쪽 경계 뒤로 아직 내용이 없다(그 경계의 종류). isMoved = 그 뒤에 새 문단이 시작했다 */
type Cursor = { page: number; tail: "start" | "saved" | "break" | null; isMoved: boolean };

const isW = (el: Element, name: string) => el.localName === name && el.namespaceURI === W;
const pick = (el: Element | null | undefined, name: string) => [...(el?.children ?? [])].find((child) => isW(child, name)) ?? null;
const readVal = (el: Element | null) => el?.getAttributeNS(W, "val") ?? null;
const isOn = (el: Element | null) => el !== null && !/^(?:0|false|off)$/.test(readVal(el) ?? "");
/** 경계 바로 뒤인가 - 여기서 다시 쪽을 나눠도 빈 쪽이 생기지 않는다 */
const isAtTop = (cursor: Cursor) => cursor.tail !== null && !cursor.isMoved;

/** 글이 아닌 run의 조각 - 나머지(글 · 그림 · 탭 …)는 내용이다 */
const SILENT_RUN_RE = /^(?:rPr|fldChar|instrText|delText|lastRenderedPageBreak|commentReference|annotationRef)$/;
/** 그리개가 안의 책갈피를 버리는 것들 - 책갈피는 그 앞에 심는다 */
export const INLINE_HOLDER_RE = /^(?:hyperlink|fldSimple|smartTag)$/;
const isFieldRun = (run: Element) => [...run.children].some((part) => part.localName === "fldChar" || part.localName === "instrText");

/** 도형 흐름도 자리(markDrawings가 먼저 바꿔 둔 책갈피) - 그림이라 내용이다 */
const isDrawingMark = (el: Element) => isW(el, "bookmarkStart") && (el.getAttributeNS(W, "name") ?? "").startsWith(DRAWING_MARK_PREFIX);

export function buildBookmark(doc: Document, name: string, id: number): Element[] {
  const start = doc.createElementNS(W, "w:bookmarkStart");
  start.setAttributeNS(W, "w:id", String(id));
  start.setAttributeNS(W, "w:name", name);
  const end = doc.createElementNS(W, "w:bookmarkEnd");
  end.setAttributeNS(W, "w:id", String(id));
  return [start, end];
}

/** 줄 · 칸 - 콘텐츠 컨트롤에 싸인 것도 */
function listCells(parent: Element, name: "tr" | "tc"): Element[] {
  return [...parent.children].flatMap((child) => (isW(child, name) ? [child] : isW(child, "sdt") ? listCells(pick(child, "sdtContent") ?? child, name) : []));
}

/** 본문을 훑으며 쪽을 세고 나눔을 책갈피로 바꾼다 */
class PageWalker {
  private marks = 0;
  /** 여기까지의 쪽에는 이미 표시를 심었다 - 표의 여러 칸에 같은 경계가 적힌다 */
  private emitted = 1;
  /** 저장해 둔 나눔을 하나라도 보았는가 */
  hasSaved = false;

  constructor(
    private readonly doc: Document,
    private readonly startsPage: ReadonlySet<Element>,
    private readonly onSectionEnd: (cursor: Cursor) => void,
  ) {}

  walkBlocks(parent: Element, cursor: Cursor, isCell: boolean): void {
    for (const child of [...parent.children]) {
      if (isW(child, "p")) this.walkParagraph(child, cursor, isCell);
      else if (isW(child, "tbl")) this.walkTable(child, cursor);
      else if (isW(child, "sdt")) this.walkBlocks(pick(child, "sdtContent") ?? child, cursor, isCell);
    }
  }

  private walkParagraph(p: Element, cursor: Cursor, isCell: boolean): void {
    const props = pick(p, "pPr");
    if (!isCell && this.startsPage.has(p) && !isAtTop(cursor)) {
      this.turn(cursor);
      const mark = this.build(`${LEAD_BREAK_MARK}${cursor.page}`);
      if (props === null) p.prepend(...mark);
      else props.after(...mark);
    }
    cursor.isMoved = true;
    this.walkInline(p, cursor, isCell);
    if (!isCell && pick(props, "sectPr") !== null) this.onSectionEnd(cursor);
  }

  private walkInline(parent: Element, cursor: Cursor, isCell: boolean): void {
    for (const child of [...parent.children]) {
      if (isW(child, "r")) this.walkRun(child, cursor, isCell);
      else if (isW(child, "sdt")) this.walkInline(pick(child, "sdtContent") ?? child, cursor, isCell);
      else if (/^(?:ins|hyperlink|smartTag|fldSimple)$/.test(child.localName)) this.walkInline(child, cursor, isCell);
      else if (/^oMath/.test(child.localName) || isDrawingMark(child)) cursor.tail = null;
    }
  }

  private walkRun(run: Element, cursor: Cursor, isCell: boolean): void {
    const isField = isFieldRun(run);
    for (const part of [...run.children]) {
      if (isW(part, "lastRenderedPageBreak")) {
        this.hasSaved = true;
        // 사람이 넣은 나눔 바로 뒤의 저장된 나눔은 같은 경계다
        if (cursor.tail === null) {
          Object.assign(cursor, { page: cursor.page + 1, tail: "saved", isMoved: false });
          if (cursor.page > this.emitted) this.plant(run, part, `${PAGE_MARK}${cursor.page}`);
          this.emitted = Math.max(this.emitted, cursor.page);
        }
      } else if (isW(part, "br") && part.getAttributeNS(W, "type") === "page") {
        if (isCell) continue; // 표 칸 안의 나눔은 Word도 쪽을 나누지 않는다
        this.turn(cursor);
        this.plant(run, part, `${BREAK_MARK}${cursor.page}`);
        part.remove();
      } else if (!isField && !SILENT_RUN_RE.test(part.localName) && !(isW(part, "t") && part.textContent === "")) cursor.tail = null;
    }
  }

  private walkTable(table: Element, cursor: Cursor): void {
    let page = cursor.page;
    let tail = cursor.tail;
    let merged = page; // 세로로 합친 칸은 아래 줄들의 쪽까지 이어진다 - 다음 줄의 시작 쪽으로 치지 않는다
    for (const row of listCells(table, "tr")) {
      let rowPage = page;
      for (const cell of listCells(row, "tc")) {
        const own: Cursor = { page, tail, isMoved: false };
        this.walkBlocks(cell, own, true);
        if (readVal(pick(pick(cell, "tcPr"), "vMerge")) === "restart") merged = Math.max(merged, own.page);
        else rowPage = Math.max(rowPage, own.page);
      }
      page = rowPage;
      tail = null;
    }
    Object.assign(cursor, { page: Math.max(page, merged), tail: null, isMoved: false });
  }

  turn(cursor: Cursor): void {
    Object.assign(cursor, { page: cursor.page + 1, tail: "break", isMoved: false });
    this.emitted = Math.max(this.emitted, cursor.page);
  }

  private build(name: string): Element[] {
    this.marks += 1;
    return buildBookmark(this.doc, `${name}_${this.marks}`, 970_000_000 + this.marks);
  }

  /** run 가운데의 자리에 책갈피 - 그리개는 책갈피를 문단 바로 아래에서만 그려 run을 앞뒤로 가른다 */
  private plant(run: Element, part: Element, name: string): void {
    let holder = run;
    while (holder.parentElement !== null && INLINE_HOLDER_RE.test(holder.parentElement.localName)) holder = holder.parentElement;
    const kids = [...run.childNodes];
    const ahead = kids.slice(0, kids.indexOf(part)).filter((node) => !(node instanceof Element && isW(node, "rPr")));
    if (holder === run && !isFieldRun(run) && ahead.some((node) => node instanceof Element)) {
      const front = run.cloneNode(false) as Element;
      const props = pick(run, "rPr");
      if (props !== null) front.append(props.cloneNode(true));
      front.append(...ahead);
      run.before(front);
    }
    holder.before(...this.build(name));
  }
}

const readSize = (section: Element) => ["w", "h"].map((name) => pick(section, "pgSz")?.getAttributeNS(W, name) ?? "").join("x");

/** 구역들의 머리말 · 꼬리말 - 적지 않은 것은 앞 구역의 것을 물려받는다. 같은 내용은 한 번만 bands에 */
function readBands(sections: readonly Element[], { readBand, hasEvenBands = false }: FlowInput): { bands: { kind: "header" | "footer"; relId: string; section: Element }[]; bySection: FlowSection["bands"][] } {
  const bands: { kind: "header" | "footer"; relId: string; section: Element }[] = [];
  const known = new Map<string, number>();
  const inherited = new Map<string, string>();
  const bySection = sections.map((section) => {
    for (const ref of section.children) {
      const kind = isW(ref, "headerReference") ? "header" : isW(ref, "footerReference") ? "footer" : null;
      if (kind !== null) inherited.set(`${kind}/${ref.getAttributeNS(W, "type") ?? "default"}`, ref.getAttributeNS(R, "id") ?? "");
    }
    const find = (kind: "header" | "footer", type: "default" | "first" | "even"): number | null => {
      const relId = inherited.get(`${kind}/${type}`);
      const content = relId === undefined ? null : readBand(relId);
      if (relId === undefined || content === null) return null;
      const key = `${kind}/${content}`;
      const at = known.get(key) ?? bands.push({ kind, relId, section }) - 1;
      known.set(key, at);
      return at;
    };
    const isFirstApart = isOn(pick(section, "titlePg"));
    return {
      firstHeader: isFirstApart ? find("header", "first") : null,
      header: find("header", "default"),
      evenHeader: hasEvenBands ? find("header", "even") : null,
      footer: find("footer", "default"),
      evenFooter: hasEvenBands ? find("footer", "even") : null,
      firstFooter: isFirstApart ? find("footer", "first") : null,
    };
  });
  return { bands, bySection };
}

/** 본문(doc)을 고친다 - 쪽 나눔은 책갈피로, 머리말 · 꼬리말은 구역에서 떼어 하나씩 맨 앞 구역에 그리게. 그린 뒤 종이를 잇는 데 쓸 계획을 돌려준다 */
export function planFlow(doc: Document, input: FlowInput): FlowPlan {
  const body = pick(doc.documentElement, "body");
  if (body === null) return { sections: [], bands: [], pages: 0 };
  const ends = [...body.getElementsByTagNameNS(W, "sectPr")].filter((el) => el.parentElement === body || (el.parentElement?.localName === "pPr" && el.closest("tbl, txbxContent") === null));
  const starts = ends.map((section, index) => {
    const type = readVal(pick(section, "type"));
    return index > 0 && (type === "continuous" || type === "nextColumn") && readSize(section) === readSize(ends[index - 1]);
  });
  const { bands, bySection } = readBands(ends, input);
  const pages: { page: number; lastPage: number }[] = [{ page: 1, lastPage: 1 }];
  const walker: PageWalker = new PageWalker(doc, input.startsPage, (cursor) => {
    const next = pages.length;
    pages[next - 1].lastPage = cursor.page;
    if (starts[next] === false && !isAtTop(cursor)) walker.turn(cursor);
    pages.push({ page: cursor.page, lastPage: cursor.page });
  });
  const cursor: Cursor = { page: 1, tail: "start", isMoved: false };
  walker.walkBlocks(body, cursor, false);
  pages[pages.length - 1].lastPage = cursor.page;

  for (const name of ["lastRenderedPageBreak", "pageBreakBefore"]) for (const el of [...body.getElementsByTagNameNS(W, name)]) el.remove();
  const sections = ends.map((section, index): FlowSection => {
    const vertical = readVal(pick(section, "vAlign"));
    const isCentered = vertical === "center";
    return { ...(pages[index] ?? pages[pages.length - 1]), isContinuous: starts[index], bands: bySection[index], hasCover: isCentered || isOn(pick(section, "titlePg")), isCentered };
  });
  const added = bands.map(({ kind, relId, section }, index) => {
    const own = doc.createElementNS(W, "w:sectPr");
    const ref = doc.createElementNS(W, `w:${kind}Reference`);
    ref.setAttributeNS(W, "w:type", "default");
    ref.setAttributeNS(R, "r:id", relId);
    own.append(ref, ...["pgSz", "pgMar"].flatMap((name) => pick(section, name)?.cloneNode(true) ?? []));
    const props = doc.createElementNS(W, "w:pPr");
    props.append(own);
    const p = doc.createElementNS(W, "w:p");
    p.append(props, ...buildBookmark(doc, `${BAND_MARK}${index}`, 960_000_000 + index));
    return p;
  });
  for (const section of ends) for (const el of [...section.children]) if (/^(?:header|footer)Reference$|^titlePg$/.test(el.localName)) el.remove();
  body.prepend(...added);
  const isTrusted = walker.hasSaved && cursor.page > 1 && cursor.page === input.savedPages;
  return { sections, bands: bands.map((band) => band.kind), pages: isTrusted ? cursor.page : 0 };
}

const NOISE_RE = /\s(?:w:rsid\w*|w14:(?:paraId|textId))="[^"]*"|<w:bookmark(?:Start(?![^>]*"sopadraw_)|End)\b[^>]*\/>|<w:(?:proofErr|lastRenderedPageBreak)\b[^>]*\/>/g;
const DRAWN_ID_RE = /(<(?:wp:docPr|pic:cNvPr)\b[^>]*?\s)id="[^"]*"/g;
const REL_REF_RE = /\br:(?:embed|link|id|pict)="([^"]*)"/g;

/** 머리말 · 꼬리말 내용의 서명 - Word는 구역마다 같은 머리말을 다른 파일로 적는다. 그림은 관계 id가 아니라 파일로 견준다. 글도 그림도 없으면 null */
export function readBandKey(xml: string, targets: ReadonlyMap<string, string>): string | null {
  if (!/<w:t(?:\s[^>]*)?>[^<]*[^<\s]|<w:(?:drawing|pict|object)\b|"sopadraw_/.test(xml)) return null;
  return xml
    .replace(/^[\s\S]*?<w:(?:hdr|ftr)\b[^>]*>/, "")
    .replace(NOISE_RE, "")
    .replace(DRAWN_ID_RE, "$1")
    .replace(REL_REF_RE, (_, id: string) => `r:${targets.get(id) ?? id}`)
    .replace(/⟦(\w+)\|[^⟧]*⟧/g, "⟦$1⟧");
}
