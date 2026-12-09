// 원본 DOCX의 도형 흐름도(Word 도형 캔버스 wpc · 도형 묶음 wpg)를 그리기 전에 책갈피 표지로 바꾸는 순수 모델 - 그리개(docx-preview)는 도형을 그리지 못하고
// 대신 그리는 VML 사본은 대개 빈 틀이다. 표지 자리에는 그린 뒤 서버가 다시 그린 PNG(간이 그림)를 넣는다(components/original/original-render.ts placeDrawingBoxes · fillDrawingImages).
// 자리는 서버 목록(GET /documents/{id}/drawings - 문단 xml_path · 문단 안 index)이고 경로는 original-place-model PartWalker로 따라간다.
// 문단 안 도형 그림을 세는 차례는 추출기 backend/app/sop/extract/docx_reader.py `_walk_inline`의 사본이다(바꾸면 함께).
// 설계 docs/superpowers/specs/2026-12-10-preview-drawing-png-design.md

import type { DrawingPlace } from "@/lib/api-documents";
import { PartWalker } from "@/lib/original-place-model";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
const WPC = "http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas";
const WPG = "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup";
const WPS = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
const WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";

/** 도형 그림 표지 책갈피 이름 접두 - 그린 DOM에서 `<span id="sopadraw_<key>">`가 된다 */
export const DRAWING_MARK_PREFIX = "sopadraw_";
// 책갈피 w:id - 줄 표지(문서 최대 id 다음부터)와 표 머리 표지(990_000_000~)와 겹치지 않게
const BOOKMARK_ID_BASE = 980_000_000;
// 추출기는 변경 추적을 받아들인 뒤 읽는다 - 지운 · 옮겨 나간 내용의 그림은 세지 않는다. 글상자 안 그림은 그 상자의 문단이 센다
const SKIPPED = new Set(["del", "moveFrom", "txbxContent"]);
// 책갈피를 그리개가 그리는 자리 - 문단(과 변경 추적 · 내용 컨트롤 안) 바로 아래. run · 링크 안의 책갈피는 버린다
const BOOKMARK_HOLDERS = new Set(["p", "ins", "moveTo", "sdtContent"]);

function* iterChildren(el: Element): Generator<Element> {
  for (let child = el.firstElementChild; child !== null; child = child.nextElementSibling) yield child;
}

const isW = (el: Element, name: string) => el.localName === name && el.namespaceURI === W;
const isMc = (el: Element, name: string) => el.localName === name && el.namespaceURI === MC;

/** 틀 크기(wp:extent)가 0보다 큰가 - 추출기 read_drawing은 크기 없는 그림을 도형 그림으로 세지 않는다 */
function hasExtent(frame: Element): boolean {
  for (const child of iterChildren(frame)) {
    if (child.namespaceURI === WP && child.localName === "extent") return Number(child.getAttribute("cx")) > 0 && Number(child.getAttribute("cy")) > 0;
  }
  return false;
}

/** 자리(spPr > a:xfrm)를 읽을 수 있는 도형(wps:wsp)이 하나라도 있는가 - 사진뿐 · 빈 캔버스는 추출기가 도형 그림으로 세지 않는다(read_drawing None) */
function hasReadableShape(root: Element): boolean {
  for (const shape of root.getElementsByTagNameNS(WPS, "wsp")) {
    for (const props of iterChildren(shape)) {
      if (props.namespaceURI !== WPS || props.localName !== "spPr") continue;
      for (const xfrm of iterChildren(props)) if (xfrm.namespaceURI === A && xfrm.localName === "xfrm") return true;
    }
  }
  return false;
}

/** w:drawing이 추출기가 도형 그림 블록으로 읽는 캔버스 · 묶음인가 - wp:inline|anchor(크기 있음) > a:graphic > a:graphicData의 자식이
 *  wpc:wpc · wpg:wgp이고 읽을 도형이 있다(서버 목록의 index와 같은 것을 세게) */
function isShapeDrawing(drawing: Element): boolean {
  for (const frame of iterChildren(drawing)) {
    if (frame.localName !== "inline" && frame.localName !== "anchor") continue;
    if (!hasExtent(frame)) continue;
    for (const graphic of iterChildren(frame)) {
      if (graphic.localName !== "graphic") continue;
      for (const data of iterChildren(graphic)) {
        if (data.localName !== "graphicData") continue;
        for (const root of iterChildren(data)) {
          const isRoot = (root.namespaceURI === WPC && root.localName === "wpc") || (root.namespaceURI === WPG && root.localName === "wgp");
          if (isRoot && hasReadableShape(root)) return true;
        }
      }
    }
  }
  return false;
}

/** 요소 안 도형 그림을 문서 차례로 - 바꿀 덩이는 그림을 감싼 맨 바깥 mc:AlternateContent(VML 사본째), 없으면 w:drawing.
 *  AlternateContent는 첫 Choice만(없으면 Fallback), 도형 그림 안으로는 내려가지 않는다 - 추출기와 같은 차례 */
function collectShapeDrawings(el: Element, out: Element[], owner: Element | null): void {
  for (const child of iterChildren(el)) {
    if (child.namespaceURI === W && SKIPPED.has(child.localName)) continue;
    if (isMc(child, "AlternateContent")) {
      let pick: Element | null = null;
      for (const branch of iterChildren(child)) if (pick === null && isMc(branch, "Choice")) pick = branch;
      if (pick === null) for (const branch of iterChildren(child)) if (pick === null && isMc(branch, "Fallback")) pick = branch;
      if (pick !== null) collectShapeDrawings(pick, out, owner ?? child);
    } else if (isW(child, "drawing") && isShapeDrawing(child)) {
      out.push(owner ?? child);
    } else {
      collectShapeDrawings(child, out, owner);
    }
  }
}

/** 그 문단(또는 경로 끝 요소) 안 도형 그림 덩이들 - 서버 목록의 index가 이 차례다 */
export function listShapeDrawings(el: Element): Element[] {
  const out: Element[] = [];
  collectShapeDrawings(el, out, null);
  return out;
}

function findAncestor(el: Element, stop: Element, test: (node: Element) => boolean): Element | null {
  for (let node = el.parentElement; node !== null && node !== stop; node = node.parentElement) if (test(node)) return node;
  return null;
}

/** 도형 그림 덩이를 책갈피 표지로 바꾼다 - 덩이가 든 run은 그 앞 · 뒤로 나눠 표지를 run 사이(문단 바로 아래)에 둔다(글 차례 그대로) */
function replaceWithMark(target: Element, key: number, root: Element): void {
  const doc = target.ownerDocument;
  const id = String(BOOKMARK_ID_BASE + key);
  const start = doc.createElementNS(W, "w:bookmarkStart");
  start.setAttributeNS(W, "w:id", id);
  start.setAttributeNS(W, "w:name", `${DRAWING_MARK_PREFIX}${key}`);
  const end = doc.createElementNS(W, "w:bookmarkEnd");
  end.setAttributeNS(W, "w:id", id);
  const run = findAncestor(target, root, (node) => isW(node, "r"));
  if (run === null) {
    target.replaceWith(start, end);
    return;
  }
  // run이 링크 · 스마트 태그 안이면 그 바깥(문단 바로 아래 자식) 뒤에 - 글 차례는 조금 밀려도 표지가 버려지지 않게
  let holder: Element = run;
  while (holder.parentElement !== null && holder.parentElement !== root && !(holder.parentElement.namespaceURI === W && BOOKMARK_HOLDERS.has(holder.parentElement.localName))) holder = holder.parentElement;
  let piece: Element = target;
  while (piece.parentElement !== null && piece.parentElement !== run) piece = piece.parentElement;
  if (holder !== run) {
    piece.remove();
    holder.after(start, end);
    return;
  }
  const after = run.cloneNode(false) as Element;
  const props = run.firstElementChild !== null && isW(run.firstElementChild, "rPr") ? run.firstElementChild : null;
  if (props !== null) after.append(props.cloneNode(true));
  while (piece.nextSibling !== null) after.append(piece.nextSibling);
  piece.remove();
  const hasContent = (el: Element) => [...iterChildren(el)].some((child) => !isW(child, "rPr"));
  run.after(start, end, ...(hasContent(after) ? [after] : []));
  if (!hasContent(run)) run.remove();
}

/**
 * 부분 XML(parts - 키는 xml_path 첫 조각, word/<키>.xml)의 도형 그림을 목록 행마다 표지 `sopadraw_<key>`로 바꾼다.
 * 경로 끝 요소 안 index번째 도형 그림만 - 경로나 그림을 못 찾은 행은 건너뛴다(그 그림은 그리개가 그리는 대로). 바꾼 부분만 다시 쓴다.
 */
export function markDrawings(parts: Record<string, string>, drawings: readonly DrawingPlace[]): { parts: Record<string, string>; marked: number[] } {
  const byPart = new Map<string, DrawingPlace[]>();
  for (const drawing of drawings) {
    const key = drawing.xml_path.split("/", 1)[0];
    byPart.set(key, [...(byPart.get(key) ?? []), drawing]);
  }
  const out = { ...parts };
  const marked: number[] = [];
  for (const [partKey, rows] of byPart) {
    const xml = parts[partKey];
    if (xml === undefined) continue;
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length > 0) continue;
    const root = doc.documentElement;
    const walker = new PartWalker(root);
    // 덩이를 모두 찾은 뒤에 바꾼다 - 바꾸는 사이 같은 문단의 그림 차례(index)가 밀리지 않게
    const lists = new Map<Element, Element[]>();
    const found: { target: Element; key: number }[] = [];
    for (const row of rows) {
      const el = walker.walk(root, row.xml_path.split("/").slice(1));
      if (el === null) continue;
      let list = lists.get(el);
      if (list === undefined) {
        list = listShapeDrawings(el);
        lists.set(el, list);
      }
      const target = list[row.index];
      if (target !== undefined && !found.some((item) => item.target === target)) found.push({ target, key: row.key });
    }
    if (found.length === 0) continue;
    for (const { target, key } of found) {
      replaceWithMark(target, key, root);
      marked.push(key);
    }
    out[partKey] = new XMLSerializer().serializeToString(doc);
  }
  return { parts: out, marked };
}
