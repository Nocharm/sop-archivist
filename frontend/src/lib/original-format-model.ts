// 원본 DOCX의 문단 속성 가운데 그리개(docx-preview)가 버리거나 거꾸로 물려받는 것 - 탭 자리 · 문단 나누기 규칙 · 문서 눈금(줄 격자).
// 문단 → 문단 스타일(basedOn 따라) → 문서 기본값의 차례로 직접 읽는다. DOM 없는 순수 모델 - 문단에 다는 것은 components/original/original-render.ts.

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const PX_PER_TWIP = 96 / 1440;
/** settings에 기본 탭 간격이 없을 때 Word의 값(0.5인치) */
const DEFAULT_TAB_TWIPS = 720;

/** 탭 멈춤 하나 - pos는 글 여백(들여쓰기 전)에서 잰 px */
export type TabStop = { pos: number; align: "left" | "center" | "right"; leader: "dot" | "dash" | "line" | "middle" | null };

/** 문단 하나에서 그리개가 버린 것 - Word의 처음 값이면 적지 않는다 */
export interface ParagraphFormat {
  /** 이 문단에 탭 글자가 있다 - 멈춤이 없으면 빈 목록(기본 간격만) */
  tabs?: TabStop[];
  /** 외톨이 줄 막기(w:widowControl)를 껐다 */
  isWidowAllowed?: true;
  /** 현재 단락을 나누지 않음(w:keepLines) */
  isKept?: true;
  /** 줄이 맞추는 격자 간격(px) */
  grid?: number;
}

/** 반올림 오차만큼 지나친 멈춤을 다시 잡지 않게(px) */
const TAB_EPSILON_PX = 0.5;

/**
 * 글이 pen에 있을 때 탭이 갈 멈춤 - 문서의 멈춤, 내어쓰기 자리(hangingAt), 그 뒤로 기본 간격의 배수. right · margin은 들여쓰기 안 오른쪽 끝과 글 여백의 오른쪽 끝.
 * 글 여백 밖의 오른쪽 · 가운데 멈춤은 오른쪽 끝에 맞춘다(Word 2013 이후). 그 줄에 갈 곳이 없으면 null
 */
export function findTabStop(input: { pen: number; stops: readonly TabStop[]; hangingAt: number | null; every: number; right: number; margin: number }): TabStop | null {
  const { pen, hangingAt, every, right, margin } = input;
  const stops = [...input.stops];
  if (hangingAt !== null && !stops.some((stop) => Math.abs(stop.pos - hangingAt) < TAB_EPSILON_PX)) stops.push({ pos: hangingAt, align: "left", leader: null });
  stops.sort((a, b) => a.pos - b.pos);
  const next = stops.find((stop) => stop.pos > pen + TAB_EPSILON_PX);
  if (next === undefined) {
    if (!(every > 0)) return null;
    const pos = (Math.floor((Math.max(pen, stops.at(-1)?.pos ?? pen) + TAB_EPSILON_PX) / every) + 1) * every;
    return pos < right ? { pos, align: "left", leader: null } : null;
  }
  if (next.pos <= margin + TAB_EPSILON_PX) return next;
  return next.align === "left" ? null : { ...next, pos: right, align: "right" };
}

export interface FormatReader {
  /** 기본 탭 간격(px) */
  defaultTab: number;
  /** 문서 차례의 문단마다 - 적을 것이 없으면 null */
  readPart: (doc: Document, hasGrid: boolean) => (ParagraphFormat | null)[];
}

const readVal = (el: Element | null | undefined) => el?.getAttributeNS(W, "val") ?? null;

function pickChild(el: Element | null | undefined, name: string): Element | null {
  for (let child = el?.firstElementChild ?? null; child !== null; child = child.nextElementSibling) if (child.localName === name && child.namespaceURI === W) return child;
  return null;
}

/** 켜고 끄는 속성 - 요소가 있고 값이 없으면 켬, 요소가 없으면 null(위에서 물려받는다) */
function readOnOff(props: Element | null, name: string): boolean | null {
  const el = pickChild(props, name);
  return el === null ? null : !/^(?:0|false|off)$/.test(readVal(el) ?? "");
}

const LEADERS: Record<string, TabStop["leader"]> = { dot: "dot", hyphen: "dash", underscore: "line", heavy: "line", middleDot: "middle" };

/** 탭 멈춤 - 물려받은 것에 더하고, 같은 자리는 바꾸고, clear는 뺀다. bar는 멈춤이 아니다. decimal은 오른쪽 맞춤으로 */
function addTabStops(into: Map<number, TabStop>, props: Element | null): void {
  for (let tab = pickChild(props, "tabs")?.firstElementChild ?? null; tab !== null; tab = tab.nextElementSibling) {
    const twips = Number.parseInt(tab.getAttributeNS(W, "pos") ?? "", 10);
    const kind = readVal(tab) ?? "left";
    if (Number.isNaN(twips) || kind === "bar") continue;
    if (kind === "clear") into.delete(twips);
    else {
      const align = kind === "center" ? "center" : kind === "right" || kind === "end" || kind === "decimal" ? "right" : "left";
      into.set(twips, { pos: twips * PX_PER_TWIP, align, leader: LEADERS[tab.getAttributeNS(W, "leader") ?? ""] ?? null });
    }
  }
}

/** 구역의 격자 간격(px) - 종류를 적지 않은 격자(linePitch만)는 Word도 줄을 맞추지 않는다 */
function readGrid(section: Element | null): number | null {
  const grid = pickChild(section, "docGrid");
  if (grid === null || !/^(?:lines|linesAndChars|snapToChars)$/.test(grid.getAttributeNS(W, "type") ?? "")) return null;
  const pitch = Number.parseInt(grid.getAttributeNS(W, "linePitch") ?? "", 10);
  return pitch > 0 ? pitch * PX_PER_TWIP : null;
}

function parse(xml: string | undefined): Document | null {
  return xml === undefined ? null : new DOMParser().parseFromString(xml, "application/xml");
}

export function createFormatReader(stylesXml: string | undefined, settingsXml: string | undefined): FormatReader {
  const styles = parse(stylesXml);
  const settings = parse(settingsXml);
  const byId = new Map<string, Element>();
  let normal: string | null = null;
  for (const style of styles?.getElementsByTagNameNS(W, "style") ?? []) {
    if (style.getAttributeNS(W, "type") !== "paragraph") continue;
    const id = style.getAttributeNS(W, "styleId") ?? "";
    byId.set(id, style);
    if (/^(?:1|true|on)$/.test(style.getAttributeNS(W, "default") ?? "")) normal ??= id;
  }
  const defaults = pickChild(styles?.getElementsByTagNameNS(W, "pPrDefault").item(0), "pPr");
  // 스타일 → 가까운 것부터의 문단 속성들(문서 기본값이 끝) - 같은 스타일의 문단이 수천이라 한 번만 따라간다
  const chains = new Map<string, Element[]>();
  const listProps = (styleId: string): Element[] => {
    const known = chains.get(styleId);
    if (known !== undefined) return known;
    const chain: Element[] = [];
    const seen = new Set<Element>();
    for (let style = byId.get(styleId); style !== undefined && !seen.has(style); style = byId.get(readVal(pickChild(style, "basedOn")) ?? "")) {
      seen.add(style);
      const props = pickChild(style, "pPr");
      if (props !== null) chain.push(props);
    }
    if (defaults !== null) chain.push(defaults);
    chains.set(styleId, chain);
    return chain;
  };
  const isCellSnapped = readOnOff(settings?.getElementsByTagNameNS(W, "compat").item(0) ?? null, "adjustLineHeightInTable") === true;
  const tabTwips = Number.parseInt(readVal(settings?.getElementsByTagNameNS(W, "defaultTabStop").item(0)) ?? "", 10);

  const readParagraph = (p: Element, hasTab: boolean, grid: number | null): ParagraphFormat | null => {
    const own = pickChild(p, "pPr");
    const named = readVal(pickChild(own, "pStyle"));
    const chain = [...(own === null ? [] : [own]), ...listProps(named !== null && byId.has(named) ? named : (normal ?? ""))];
    const resolve = (name: string, initial: boolean) => {
      for (const props of chain) {
        const value = readOnOff(props, name);
        if (value !== null) return value;
      }
      return initial;
    };
    const format: ParagraphFormat = {};
    if (hasTab) {
      const stops = new Map<number, TabStop>();
      for (const props of [...chain].reverse()) addTabStops(stops, props);
      format.tabs = [...stops.values()].sort((a, b) => a.pos - b.pos);
    }
    if (!resolve("widowControl", true)) format.isWidowAllowed = true;
    if (resolve("keepLines", false)) format.isKept = true;
    if (grid !== null && resolve("snapToGrid", true)) format.grid = grid;
    return Object.keys(format).length === 0 ? null : format;
  };

  return {
    defaultTab: (tabTwips >= 0 ? tabTwips : DEFAULT_TAB_TWIPS) * PX_PER_TWIP,
    readPart: (doc, hasGrid) => {
      const paragraphs = [...doc.getElementsByTagNameNS(W, "p")];
      const tabbed = new Set<Element>();
      for (const tab of doc.getElementsByTagNameNS(W, "tab")) {
        if (tab.parentElement?.localName !== "r") continue;
        let el: Element | null = tab.parentElement;
        while (el !== null && !(el.localName === "p" && el.namespaceURI === W)) el = el.parentElement;
        if (el !== null) tabbed.add(el);
      }
      // 구역 설정은 구역의 끝에 있다 - 뒤에서부터 읽으며 바꿔 든다
      let grid = hasGrid ? readGrid(pickChild(pickChild(doc.documentElement, "body"), "sectPr")) : null;
      const formats: (ParagraphFormat | null)[] = [];
      for (const p of paragraphs.reverse()) {
        const section = pickChild(pickChild(p, "pPr"), "sectPr");
        if (hasGrid && section !== null) grid = readGrid(section);
        formats.push(readParagraph(p, tabbed.has(p), grid !== null && (isCellSnapped || !isInCell(p)) ? grid : null));
      }
      return formats.reverse();
    },
  };
}

function isInCell(p: Element): boolean {
  for (let el = p.parentElement; el !== null; el = el.parentElement) if (el.localName === "tc" && el.namespaceURI === W) return true;
  return false;
}
