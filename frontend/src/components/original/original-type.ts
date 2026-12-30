// 원본 보기의 글꼴과 줄 높이 - 종이 안의 글은 문서의 글꼴로만 재고, Word처럼 "한 줄"을 글자 크기가 아니라 글꼴의 높이로 센다.
// 그리개(docx-preview)는 줄 간격 배수(w:line auto)를 글자 크기의 배수로 적고 글자 크기를 span에만 단다 - 그대로 두면 줄이 Word보다 좁고,
// 배수가 없는 문단은 앱 화면의 글자 크기 · 줄 높이를 물려받는다. 배수를 --ov-line(그 문단 글꼴의 한 줄 높이 ÷ 글자 크기)에 곱하게 바꾸고(scaleLineHeights),
// 다 그린 뒤 쪽을 나누기 전에 문단마다 그 값을 채운다(fitLineHeights).

import { readCssLength, readGridLine } from "@/lib/original-page-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** 문단 글꼴의 한 줄 높이 ÷ 글자 크기 */
const LINE_VAR = "--ov-line";
/** 문단의 줄 간격 - 배수면 그 수, 못 박은 간격이면 0, "최소"면 그 길이 */
const LINES_VAR = "--ov-lines";
/** 줄이 맞추는 격자 간격(px) - lib/original-format-model이 읽은 값 */
export const GRID_ATTR = "data-ov-grid";
/** 한글을 낱자에서 끊는가 - 없으면 어절로(keep-all) */
export const WORD_BREAK_VAR = "--ov-word-break";

// Word는 한중일 글꼴의 한 줄을 (올림 + 내림)의 1.3배로 잡는다 - 맑은 고딕 10pt가 17.3pt, 바탕 · 굴림 · 돋움 10pt가 13pt
const CJK_LINE_FACTOR = 1.3;
// 잴 수 없을 때(배치가 없는 환경) 쓰는 높이 비 - Arial · Times New Roman의 한 줄
const FALLBACK_RATIO = 1.15;
const PROBE_PX = 1000; // 브라우저가 글꼴 높이를 px로 반올림한다 - 크게 재야 격자 칸 수가 뒤집히지 않는다
const CJK_TEXT_RE = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const CJK_FONT_RE =
  /malgun|맑은|batang|바탕|gulim|굴림|dotum|돋움|gungsuh|궁서|nanum|나눔|noto (?:sans|serif) (?:cjk|kr|jp|sc|tc)|source han|본고딕|본명조|kopub|함초롬|hcr |휴먼|^hy|ms p?(?:gothic|mincho)|meiryo|yu (?:gothic|mincho)|simsun|simhei|mingliu|yahei/i;
// 이만큼은 한중일 글자여야 한중일 줄로 친다 - 긴 영문 한 덩이에 든 낱말 하나가 모든 줄을 키우지 않게
const CJK_SHARE = 0.1;
const LINE_HEIGHT_RE = /(?<![\w-])line-height:\s*([^;}!]+?)\s*(?=[;}!]|$)/g;
/** 빈 문단의 문단 기호 크기를 싣는 책갈피 이름(뒤에 반 포인트 수) - 그리개가 문단 기호의 글자 속성을 버린다 */
export const BLANK_MARK = "sopablank_";

/** CSS 글의 줄 간격을 글꼴 높이로 - 배수는 글꼴 한 줄의 배수, "최소"(calc(100% + pt))는 한 줄과 견준 큰 쪽, 못 박은 값은 그대로. 어느 쪽인지는 --ov-lines에 남긴다 */
export function scaleLineHeights(css: string): string {
  return css.replace(LINE_HEIGHT_RE, (_, value: string) => {
    if (/^\d*\.?\d+$/.test(value)) return `${LINES_VAR}: ${value}; line-height: calc(${value} * var(${LINE_VAR}))`;
    const least = /^calc\(100% \+ ([\d.]+(?:pt|px))\)$/.exec(value)?.[1];
    if (least === undefined) return `${LINES_VAR}: 0; line-height: ${value}`;
    return `${LINES_VAR}: ${least}; line-height: max(${least}, 1em * var(${LINE_VAR}))`;
  });
}

/** 문서의 기본 문단이 한글을 낱자에서 끊는가(w:wordWrap 끔 - Word의 "한글 단어 잘림 허용"). 기본 문단 스타일 → 문서 기본값 차례로 읽고, 없으면 어절로 끊는다 */
export function isHangulBreakAllowed(stylesXml: string): boolean {
  const doc = new DOMParser().parseFromString(stylesXml, "application/xml");
  const isDefault = (style: Element) => style.getAttributeNS(W, "type") === "paragraph" && /^(?:1|true|on)$/.test(style.getAttributeNS(W, "default") ?? "");
  const normal = [...doc.getElementsByTagNameNS(W, "style")].find(isDefault);
  const defaults = doc.getElementsByTagNameNS(W, "pPrDefault").item(0);
  for (const from of [normal, defaults]) {
    const wrap = from?.getElementsByTagNameNS(W, "wordWrap").item(0);
    if (wrap) return /^(?:0|false|off)$/.test(wrap.getAttributeNS(W, "val") ?? "");
  }
  return false;
}

function listFamilies(value: string): string[] {
  return value.split(",").map((name) => name.trim().replace(/^["']|["']$/g, ""));
}

/** 글꼴의 한 줄 높이를 재는 자 - 같은 글꼴은 한 번만 잰다. 끝나면 remove */
function createLineRuler(root: HTMLElement): { read: (family: string, cjk: boolean) => number; remove: () => void } {
  const doc = root.ownerDocument;
  const box = doc.createElement("div");
  box.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap;";
  const scale = doc.createElement("div"); // 종이 배율(zoom)이 걸려도 비율은 같게 - 100px 자와 견준다
  scale.style.height = `${PROBE_PX}px`;
  const line = doc.createElement("div");
  line.style.lineHeight = "normal";
  line.style.fontSize = `${PROBE_PX}px`;
  const glyph = doc.createElement("span");
  glyph.textContent = "A";
  line.append(glyph);
  box.append(scale, line);
  root.append(box);
  const known = new Map<string, number>();
  const read = (family: string, cjk: boolean): number => {
    const key = `${cjk}|${family}`;
    let ratio = known.get(key);
    if (ratio === undefined) {
      const names = listFamilies(family);
      // 한글 문단은 목록에서 한글을 그리는 글꼴로 잰다 - 그리개는 영문 글꼴을 앞에 적는다
      line.style.fontFamily = cjk ? `"${names.find((name) => CJK_FONT_RE.test(name)) ?? names.at(-1)}"` : family;
      // 한중일 글꼴은 줄 사이 여백(lineGap)을 뺀 글자 높이(인라인 상자)로, 그 밖은 글꼴이 정한 한 줄로
      const height = (cjk ? glyph : line).getBoundingClientRect().height / scale.getBoundingClientRect().height;
      ratio = (height > 0 && Number.isFinite(height) ? height : cjk ? 1 : FALLBACK_RATIO) * (cjk ? CJK_LINE_FACTOR : 1);
      known.set(key, ratio);
    }
    return ratio;
  };
  return { read, remove: () => box.remove() };
}

/** 문단의 줄 간격 - 못 박은 간격이면 null */
function readSpacing(p: HTMLElement): { multiple: number } | { least: number } | null {
  const value = getComputedStyle(p).getPropertyValue(LINES_VAR).trim() || "1";
  const least = readCssLength(value);
  if (/[a-z]$/.test(value)) return { least };
  return least > 0 ? { multiple: least } : null;
}

/** 문단의 줄 상자 높이와, 쪽 끝에서 아래 여백에 걸쳐도 되는 만큼(px) - 배수로 늘어난 간격은 글 아래에 있다고 치고, 격자에서는 위아래로 반씩이다 */
export function readLineBox(p: HTMLElement): { height: number; hang: number } {
  const style = getComputedStyle(p);
  const size = Number.parseFloat(style.fontSize) || 0;
  const natural = size * (Number.parseFloat(style.getPropertyValue(LINE_VAR)) || FALLBACK_RATIO);
  const height = Number.parseFloat(style.lineHeight) || natural;
  const spacing = readSpacing(p);
  if (spacing === null || !("multiple" in spacing)) return { height, hang: 0 };
  return { height, hang: Math.max(0, (height - natural) / (p.hasAttribute(GRID_ATTR) ? 2 : 1)) };
}

function readMultiple(p: HTMLElement): number {
  const spacing = readSpacing(p);
  return spacing !== null && "multiple" in spacing ? spacing.multiple : 0;
}

/** 글 한 덩이(글자 노드의 부모) - 문단에 크기를 달기 전에 잰 제 크기 · 글꼴 */
type TextRun = { p: HTMLElement; holder: HTMLElement; size: number; family: string; length: number; cjk: boolean };

function isCjkRun(text: string, family: string): boolean {
  if (CJK_FONT_RE.test(listFamilies(family)[0])) return true;
  const letters = [...text].filter((letter) => letter.trim() !== "");
  return letters.length > 0 && letters.filter((letter) => CJK_TEXT_RE.test(letter)).length >= letters.length * CJK_SHARE;
}

/**
 * 문단마다 가장 긴 글의 크기 · 글꼴과 그 한 줄 높이 비를 단다 - 문단 자체가 앱 글자 크기로 줄을 떠받치지 않고, 자동 번호가 글과 같은 크기이고, 빈 문단도 제 한 줄을 차지한다.
 * 크기를 물려받던 다른 글은 제 크기에 못 박고, 영문 문단에 섞인 한글 글은 그 줄만 키운다. 붙인 뒤 쪽을 나누기 전에 부른다 - 읽기와 쓰기를 번갈아 하지 않는다.
 */
export function fitLineHeights(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const runs: TextRun[] = [];
  const mains = new Map<HTMLElement, TextRun>();
  const note = (p: HTMLElement, holder: HTMLElement, text: string) => {
    const style = getComputedStyle(holder);
    const run = { p, holder, size: Number.parseFloat(style.fontSize) || 0, family: style.fontFamily, length: text.length, cjk: isCjkRun(text, style.fontFamily) };
    if (run.size === 0) return;
    runs.push(run);
    if (run.length > (mains.get(p)?.length ?? -1)) mains.set(p, run);
  };
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    const p = text.trim() === "" ? null : node.parentElement?.closest<HTMLElement>("p");
    if (p && node.parentElement) note(p, node.parentElement, text);
  }
  // 글이 없는 문단은 빈 span을 잠깐 넣어 그 문단 스타일의 글자를 읽고, 문단 기호에 제 크기가 있으면 그것으로
  const blanks = [...root.querySelectorAll<HTMLElement>("p")].filter((p) => !mains.has(p));
  const probes = blanks.map((p) => p.appendChild(doc.createElement("span")));
  blanks.forEach((p, index) => note(p, probes[index], ""));
  for (const probe of probes) probe.remove();
  for (const mark of root.querySelectorAll(`span[id^="${BLANK_MARK}"]`)) {
    const main = mains.get(mark.closest("p") as HTMLElement);
    if (main?.length === 0) main.size = (Number.parseInt(mark.id.slice(BLANK_MARK.length), 10) / 2) * (96 / 72);
    mark.remove();
  }

  const ruler = createLineRuler(root);
  const ratios = new Map([...mains].map(([p, main]) => [p, ruler.read(main.family, main.cjk)]));
  // 격자에 맞추는 문단은 줄 높이를 길이로 못 박는다 - 다른 크기 · 글꼴의 글은 칸이 더 필요할 때만 제 높이를, 아니면 0(글꼴이 섞인 줄이 조금씩 늘지 않게)
  const snapped = new Map<HTMLElement, number>();
  for (const [p, main] of mains) {
    const grid = Number(p.getAttribute(GRID_ATTR));
    const spacing = grid > 0 ? readSpacing(p) : null;
    if (spacing !== null) snapped.set(p, readGridLine((ratios.get(p) ?? FALLBACK_RATIO) * main.size, grid, spacing));
  }
  const fitted = runs.flatMap((run) => {
    const line = snapped.get(run.p);
    const main = mains.get(run.p);
    if (line === undefined || run.length === 0 || (main?.size === run.size && main.family === run.family && main.cjk === run.cjk)) return [];
    const own = readGridLine(ruler.read(run.family, run.cjk) * run.size, Number(run.p.getAttribute(GRID_ATTR)), readSpacing(run.p) ?? { multiple: 1 });
    return [{ holder: run.holder, lineHeight: own > line ? `${own}px` : "0" }];
  });
  const raised = runs
    .filter((run) => run.cjk && mains.get(run.p)?.cjk === false && !snapped.has(run.p))
    .map((run) => ({ holder: run.holder, height: ruler.read(run.family, true) * readMultiple(run.p) }));
  ruler.remove();
  for (const [p, main] of mains) {
    p.style.fontSize = `${main.size}px`;
    p.style.fontFamily = main.family;
    p.style.setProperty(LINE_VAR, (ratios.get(p) ?? FALLBACK_RATIO).toFixed(3));
  }
  for (const [p, line] of snapped) p.style.lineHeight = `${line}px`;
  for (const { holder, lineHeight } of fitted) holder.style.lineHeight = lineHeight;
  for (const { holder, height } of raised) if (height > 0) holder.style.lineHeight = height.toFixed(3);
  const moved = runs
    .filter((run) => run.length > 0)
    .map((run) => {
      const now = getComputedStyle(run.holder);
      return { run, size: Number.parseFloat(now.fontSize) !== run.size, family: now.fontFamily !== run.family };
    });
  for (const { run, size, family } of moved) {
    if (size) run.holder.style.fontSize = `${run.size}px`;
    if (family) run.holder.style.fontFamily = run.family;
  }
}

/** 종이 바탕 글 - 앱 화면의 글꼴 · 크기 · 줄 높이 · 줄바꿈이 그림자 뿌리 안으로 물려 내려오는 것을 끊는다. 값이 없는 문서는 Word의 처음 값(Times New Roman 10pt) */
export function buildTypeCss(paper: string): string {
  return `
div.${paper}-wrapper { ${LINE_VAR}: ${FALLBACK_RATIO}; font: 10pt / var(${LINE_VAR}) "Times New Roman", Batang, serif; letter-spacing: normal; word-break: var(${WORD_BREAK_VAR}, keep-all); overflow-wrap: break-word; }
section.${paper} { hyphens: manual; }
/* 배수가 없는 문단은 한 줄 - 문서 스타일이 늘 이기게 무게를 비운다 */
:where(.${paper}) :where(p) { ${LINES_VAR}: 1; line-height: var(${LINE_VAR}); }
.${paper} p { min-height: 1lh; }
`;
}
