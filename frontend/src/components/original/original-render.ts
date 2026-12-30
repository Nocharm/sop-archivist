// 원본 DOCX를 그리고 그린 DOM을 다듬는 React 없는 모듈 - 표지 심은 부분 파일로 다시 묶어 docx-preview로 그린 뒤
// 위험한 링크를 지우고, 종이 높이로 쪽을 나누고, 쪽 번호를 채우고, EMF·WMF 그림은 emf-converter로 PNG를 그리고 못 그린 것만 빗금 상자로 바꾼다.
// Word 도형 흐름도는 표지(lib/original-drawing-model) 자리에 그림 크기 상자를 쪽 나누기 전에 두고, 서버가 다시 그린 PNG(간이 그림)를 뒤에 넣는다(placeDrawingBoxes · fillDrawingImages).
// 목록 번호는 그리개의 카운터를 쓰지 않는다 - 번호 형식 수준의 문단은 그리개 번호를 끄고(sopa-ov-autonum), As-is 줄과 짝지어진 문단에만
// 서버가 그 줄에서 읽은 번호(/asis 줄의 number)를 같은 ::before 자리에 넣는다(applyServerNumbers). 짝 없는 번호 문단(목차 등)은 번호 없이, 글머리표는 그리개 그대로.
// 그리개(docx-preview · jszip)는 원본을 처음 열 때 import()로만 불러온다 - 첫 화면 번들에 넣지 않는다.
// 올린 문서에서 온 CSS와 링크를 거르는 곳은 이 파일 하나다(scopeRenderedStyles · stripUnsafeLinks).
// 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.2·§5.3·§5.5, v2는 docs/architecture/frontend.md 3절 "원본 보기"

import type JSZip from "jszip";

import type { DrawingPlace } from "@/lib/api-documents";
import { DRAWING_MARK_PREFIX } from "@/lib/original-drawing-model";
import { createFormatReader, type FormatReader, type ParagraphFormat } from "@/lib/original-format-model";
import { findNumberingPart, readNumberedLevels } from "@/lib/original-numbering-model";
import { MARK_PREFIX, type OriginalPlace, type PlaceMark } from "@/lib/original-place-model";
import { PAGE_SLACK_PX, planPageBreaks, planRowBreaks, readCssLength, type FlowBox } from "@/lib/original-page-model";

import { listParts } from "@/lib/original-target";

import { KEEP_ATTR, REST_CLASS, SPLIT_CSS, WIDOW_ATTR, carryMergedCells, clampRowSpans, cutParagraph, justifyCutLine, linkParts, planParagraph, readScale } from "./original-split";
import { TABS_ATTR, TAB_EVERY_ATTR } from "./original-tabs";
import { BLANK_MARK, GRID_ATTR, WORD_BREAK_VAR, buildTypeCss, isHangulBreakAllowed, scaleLineHeights } from "./original-type";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** 그리개 클래스 접두 - 그리개 <style>의 선택자가 모두 이 이름 아래라 앱 CSS와 섞이지 않는다 */
export const OV_CLASS = "sopa-ov";
/** 쪽 번호 필드 결과를 그리기 전에 바꿔 두는 표지 글자 - 쪽을 나눈 뒤 그 장의 번호·전체 장 수로 채운다 */
export const PAGE_TOKEN = "⟦PAGE⟧";
export const NUMPAGES_TOKEN = "⟦NUMPAGES⟧";

// 표 머리 반복 줄(w:tblHeader)을 그린 뒤에도 알아보게 심는 책갈피 이름 - 그리개가 줄에 표시를 남기지 않는다
const HEAD_ROW_MARK = "sopahead_";
// 쪽 나눔으로 시작하는 문단(그리개가 앞 쪽에 빈 껍데기를 남긴다)과 각주 참조에 심는 책갈피 이름
const SOFT_LEAD_MARK = "sopalead_soft_";
const HARD_LEAD_MARK = "sopalead_hard_";
const VOID_LEAD_MARK = "sopalead_void_"; // 일부러 비운 쪽 - 저장해 둔 나눔 바로 뒤가 사람이 넣은 나눔뿐인 문단
const MID_BREAK_MARK = "sopalead_half_"; // 글 가운데의 나눔 - 그리개가 문단을 두 쪽에 나눠 그린다. auto = Word가 저장해 둔 나눔
const SAVED_CUT_CLASS = `${OV_CLASS}-saved-cut`;
const LEAD_REST_MARK = "sopalead_rest_"; // 나눔 뒤 이어지는 글 쪽 - 껍데기와 번호가 같다
const NOTE_MARK = "sopanote_";
// 그리개가 버린 문단 속성(lib/original-format-model)을 그린 문단과 짝지을 책갈피 이름 - 뒤에 formats의 차례
const FORMAT_MARK = "sopaform_";
const RUN_TAB_RE = /<(?:\w+:)?tab\s*\/>/;
const HEAD_ROW_CLASS = `${OV_CLASS}-head-row`;
const UNRENDERABLE_CLASS = `${OV_CLASS}-unrenderable`;
const DRAWING_CLASS = `${OV_CLASS}-drawing`;
const DRAWING_TAG_CLASS = `${OV_CLASS}-drawing-tag`;
const DRAWING_DOWNLOAD_CLASS = `${OV_CLASS}-drawing-download`;
/** 도형 그림 실패 상자의 원본 받기 단추 표시 - 그림자 뿌리 안이라 부품(original-view)이 누르기를 composedPath로 알아본다 */
export const DRAWING_DOWNLOAD_ATTR = "data-ov-download";
const EMU_PER_PX = 9525; // DrawingML 길이 단위 - 914400 EMU = 1인치 = 96px
const SAFE_HREF_RE = /^(https?:|#)/i;
const METAFILE_SRC_RE = /^data:(?:image\/(?:x-)?(?:emf|wmf)|application\/x-msmetafile)[;,]|\.(?:emf|wmf)(?:[?#]|$)/i;
const METAFILE_PART_RE = /^word\/media\/.+\.(?:emf|wmf)$/i;
const HEADER_FOOTER_PART_RE = /^word\/(?:header|footer)\d*\.xml$/;
// 번호 형식 수준의 자동 번호 문단 - 그리개 번호(::before)를 끄고, 줄과 짝지어진 문단은 data-ov-num(서버 번호 + 번호 뒤 간격)을 같은 자리에 보인다
const AUTONUM_CLASS = `${OV_CLASS}-autonum`;
// 그리개가 자동 번호 문단에 다는 클래스 `sopa-ov-num-<numId>-<ilvl>` - 수준이 없는 꼴(-undefined)은 그리개도 그리지 않는다
const NUM_CLASS_RE = new RegExp(`^${OV_CLASS}-num-(\\d+-\\d+)$`);

const partPath = (key: string) => `word/${key}.xml`;

/** 경로에 나오는 부분 파일(본문 · 머리말 · 각주 …)만 꺼낸다 - 본문은 표 머리 줄 표시 때문에 늘. extraPaths는 도형 그림 자리 */
export async function readPartsToMark(file: Blob, places: readonly OriginalPlace[], extraPaths: readonly string[] = []): Promise<Record<string, string>> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(file);
  const keys = new Set(["document"]);
  for (const place of places) for (const path of place.paths) keys.add(path.split("/", 1)[0]);
  for (const path of extraPaths) keys.add(path.split("/", 1)[0]);
  const parts: Record<string, string> = {};
  await Promise.all(
    [...keys].map(async (key) => {
      const entry = zip.file(partPath(key));
      if (entry !== null) parts[key] = await entry.async("string");
    }),
  );
  return parts;
}

/** 표지 심은 부분 파일로 DOCX를 다시 묶어 host에 그린다(그리개 <style>은 걸러서 styleHost에) - 둘 다 openOriginalRoot의 그림자 뿌리 안 */
export async function renderOriginal(file: Blob, parts: Record<string, string>, host: HTMLElement, styleHost: HTMLElement): Promise<void> {
  const [{ default: JSZip }, docx] = await Promise.all([import("jszip"), import("docx-preview")]);
  const zip = await JSZip.loadAsync(file);
  const names = Object.keys(zip.files);
  for (const [key, xml] of Object.entries(parts)) zip.file(partPath(key), xml);
  const [docStyles, docSettings] = await Promise.all(["styles", "settings"].map(async (key) => zip.file(partPath(key))?.async("string")));
  const reader = createFormatReader(docStyles, docSettings);
  const formats: ParagraphFormat[] = [];
  await Promise.all(
    names
      .filter((name) => HEADER_FOOTER_PART_RE.test(name))
      .map(async (name) => {
        const xml = await zip.files[name].async("string");
        const paged = xml.includes("PAGE") ? markPageFields(xml) : xml;
        const marked = RUN_TAB_RE.test(paged) ? markBandTabs(paged, reader, formats) : paged;
        if (marked !== xml) zip.file(name, marked);
      }),
  );
  const body = await zip.file(partPath("document"))?.async("string");
  if (body !== undefined) {
    const headed = body.includes("tblHeader") ? markHeaderRows(body) : body;
    const marked = fillPageDefaults(markPaperPlaces(headed, reader, formats));
    if (marked !== body) zip.file(partPath("document"), marked);
  }
  const levels = await readListLevels(zip);
  if (docStyles !== undefined && isHangulBreakAllowed(docStyles)) host.style.setProperty(WORD_BREAK_VAR, "normal");
  const repacked = await zip.generateAsync({ type: "blob" });
  // 그리개 <style>은 올린 문서에서 만든 글이다 - 문서에 붙이기 전에(붙이면 @import · url()을 바로 받으러 간다) 떼어 둔 곳에 그려 거른다
  const staging = host.ownerDocument.createElement("div");
  await docx.renderAsync(repacked, host, staging, {
    className: OV_CLASS,
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: false,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    experimental: false,
    // 그림은 보통 blob 주소라 형식을 알 수 없다 - 메타파일이 든 문서만 형식이 보이는 data 주소로 그려 빗금 상자로 바꾼다
    useBase64URL: names.some((name) => METAFILE_PART_RE.test(name)),
  });
  scopeRenderedStyles(staging);
  styleHost.replaceChildren(...staging.childNodes);
  for (const mark of host.querySelectorAll(`span[id^="${HEAD_ROW_MARK}"]`)) {
    mark.closest("tr")?.classList.add(HEAD_ROW_CLASS);
    mark.remove();
  }
  for (const p of host.querySelectorAll<HTMLElement>("p[style]")) {
    const css = p.getAttribute("style") ?? "";
    if (css.includes("line-height")) p.setAttribute("style", scaleLineHeights(css));
  }
  joinPageLeads(host);
  stampFormats(host, formats);
  host.setAttribute(TAB_EVERY_ATTR, String(reader.defaultTab));
  markAutoNumbers(host, levels);
}

function listArticles(page: Element): Element[] {
  return [...page.children].filter((child) => child.tagName === "ARTICLE");
}

/**
 * 쪽 나눔으로 시작하는 문단을 하나로 - 그리개는 나눔 앞(빈 껍데기)을 앞 쪽에, 글을 다음 쪽에 따로 그리고 줄 표지를 껍데기에 남긴다.
 * 표지를 글이 있는 쪽으로 옮긴다. Word가 저장해 둔 나눔이면 껍데기는 원본에 없는 것이라 지우고, 그래서 빈 쪽이 되면 그 쪽도 지운다(사람이 넣은 나눔 바로 뒤).
 */
function joinPageLeads(host: HTMLElement): void {
  for (const mark of host.querySelectorAll(`span[id^="${MID_BREAK_MARK}"]`)) {
    const [kind, key] = mark.id.slice(MID_BREAK_MARK.length).split("_");
    const restMark = host.querySelector(`span[id="${LEAD_REST_MARK}${key}"]`);
    const [first, rest] = [mark.closest("p"), restMark?.closest("p") ?? null];
    mark.remove();
    restMark?.remove();
    if (first === null || rest === null || first === rest) continue;
    linkParts(first, rest);
    if (kind === "auto") first.classList.add(SAVED_CUT_CLASS);
  }
  for (const mark of host.querySelectorAll([SOFT_LEAD_MARK, HARD_LEAD_MARK, VOID_LEAD_MARK].map((prefix) => `span[id^="${prefix}"]`).join())) {
    const isVoid = mark.id.startsWith(VOID_LEAD_MARK);
    const soft = mark.id.startsWith(SOFT_LEAD_MARK);
    const restMark = host.querySelector(`span[id="${LEAD_REST_MARK}${mark.id.slice(SOFT_LEAD_MARK.length)}"]`);
    const shell = mark.closest("p");
    const rest = restMark?.closest("p");
    mark.remove();
    restMark?.remove();
    const page = shell?.closest(`section.${OV_CLASS}`);
    const next = rest?.closest(`section.${OV_CLASS}`);
    if (!shell || !rest || !page || !next || page === next) continue; // 그리개가 나누지 않았다
    if (isVoid) {
      rest.remove(); // 껍데기가 빈 쪽을 지킨다 - 나눔 뒤에는 글이 없다
      continue;
    }
    rest.prepend(...shell.querySelectorAll("span[id]"));
    if (!soft) continue;
    shell.remove();
    if (listArticles(page).some((article) => article.childElementCount > 0)) continue;
    // 머리말 · 꼬리말은 지우는 쪽의 것으로 - 구역 첫 쪽의 것(없음도)이 거기 붙어 있다
    for (const band of ["HEADER", "FOOTER"]) {
      const kept = [...page.children].find((child) => child.tagName === band);
      [...next.children].find((child) => child.tagName === band)?.remove();
      if (kept) next.insertBefore(kept, band === "HEADER" ? next.firstChild : null);
    }
    page.remove();
  }
}

/** 그리개가 버린 문단 속성을 그린 문단에 단다 - 나뉜 조각에도. 머리말은 쪽마다 같은 표지로 그려져 있다 */
function stampFormats(host: HTMLElement, formats: readonly ParagraphFormat[]): void {
  for (const mark of host.querySelectorAll(`span[id^="${FORMAT_MARK}"]`)) {
    const p = mark.closest("p");
    const format = formats[Number(mark.id.slice(FORMAT_MARK.length))];
    mark.remove();
    if (p === null || format === undefined) continue;
    for (const part of listParts(host, p)) {
      if (format.tabs !== undefined) part.setAttribute(TABS_ATTR, JSON.stringify(format.tabs));
      if (format.grid !== undefined) part.setAttribute(GRID_ATTR, String(format.grid));
      part.toggleAttribute(WIDOW_ATTR, format.isWidowAllowed === true);
      part.toggleAttribute(KEEP_ATTR, format.isKept === true);
    }
  }
}

/** 번호 형식 수준들(lib/original-numbering-model readNumberedLevels) - numbering 부분이 없으면 빈 표 */
async function readListLevels(zip: JSZip): Promise<Map<string, string>> {
  const rels = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? null;
  const numbering = await zip.file(findNumberingPart(rels))?.async("string");
  return numbering === undefined ? new Map() : readNumberedLevels(numbering);
}

/** 번호 형식 수준의 자동 번호 문단에 AUTONUM_CLASS와 번호 뒤 간격(data-ov-suff)을 단다 - 이 문단들은 그리개 번호를 숨긴다(OV_SHADOW_CSS) */
function markAutoNumbers(root: HTMLElement, levels: ReadonlyMap<string, string>): void {
  if (levels.size === 0) return;
  for (const p of root.querySelectorAll<HTMLElement>(`p[class*="${OV_CLASS}-num-"]:not(.${REST_CLASS})`)) {
    for (const name of p.classList) {
      const suffix = levels.get(NUM_CLASS_RE.exec(name)?.[1] ?? "");
      if (suffix === undefined) continue;
      p.classList.add(AUTONUM_CLASS);
      p.dataset.ovSuff = suffix;
      break;
    }
  }
}

/**
 * 줄과 짝지어진 자동 번호 문단에 서버가 그 줄에서 읽은 번호를 건다(data-ov-num, ::before 자리에 그린다). 건 문단 수를 돌려준다.
 * 줄의 첫 표지가 정확히 찾은 문단 · 표 칸이고 그 문단이 자동 번호 문단일 때만 - 한 문단을 나눈 줄들은 앞 줄(문서 차례)의 값을 쓴다.
 * 번호가 없거나(null) 짝이 없는 자동 번호 문단은 번호 없이 둔다. 그려 둔 원본을 다시 붙일 때도 불러 지금 값으로 다시 건다.
 */
export function applyServerNumbers(root: HTMLElement, marks: ReadonlyMap<number, readonly PlaceMark[]>, numbers: ReadonlyMap<number, string | null>): number {
  for (const p of root.querySelectorAll<HTMLElement>(`p.${AUTONUM_CLASS}[data-ov-num]`)) delete p.dataset.ovNum;
  // 표지는 한 번에 모아 둔다 - 줄마다 querySelector로 찾으면 7천 줄 문서에서 DOM을 7천 번 훑는다
  const anchors = new Map([...root.querySelectorAll(`[id^="${MARK_PREFIX}"]`)].map((el) => [el.id, el]));
  const claimed = new Set<HTMLElement>();
  let applied = 0;
  for (const [lineId, lineMarks] of marks) {
    // 첫 표지 하나만 - 서버는 번호를 줄의 첫 조각에서 읽는다(numbering read_number_range spans[0]). 첫 조각이 타자 번호 문단이면
    // 뒤 자동 번호 문단에 그 번호를 붙이지 않는다. 둘째 이후의 자동 번호 문단은 번호 없이 둔다
    const first = lineMarks[0];
    if (first === undefined || first.id === "" || !first.exact || first.paint === "table") continue;
    const target = anchors.get(first.id)?.closest<HTMLElement>("p") ?? null;
    if (target === null || !target.classList.contains(AUTONUM_CLASS) || claimed.has(target)) continue;
    claimed.add(target);
    const value = numbers.get(lineId)?.trim() ?? "";
    if (value === "") continue;
    target.dataset.ovNum = `${value}${target.dataset.ovSuff ?? ""}`;
    applied += 1;
  }
  return applied;
}

/** 번호 없이 보이는 자동 번호 문단 수(짝지어진 줄이 없거나 서버 번호가 없는 문단) - 원본만 보는 창이 "자동 번호는 보이지 않는다"고 알릴 때 쓴다 */
export function countUnnumbered(root: HTMLElement): number {
  return root.querySelectorAll(`p.${AUTONUM_CLASS}:not([data-ov-num])`).length;
}

// 장 설정에 종이 크기 · 여백이 없을 때 Word가 쓰는 값(한국어 Word 기본 A4, 위아래 · 좌우 2.54cm) - 단위 twip(1/1440인치)
const DEFAULT_PAGE_SIZE = '<w:pgSz w:w="11906" w:h="16838"/>';
const DEFAULT_PAGE_MARGIN = '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/>';
const SECTION_RE = /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g;

/** 장 설정(w:sectPr)에 종이 크기 · 여백이 빠졌으면 Word 기본값을 채운다 - 없으면 그리개가 종이 없이 한 장으로 그려 쪽을 못 나눈다.
 *  장 설정이 아예 없는 본문은 끝에 하나를 더한다. 바꿀 것이 없으면 같은 글을 돌려준다 */
export function fillPageDefaults(xml: string): string {
  const fill = (section: string) => {
    const missing = (section.includes("<w:pgSz") ? "" : DEFAULT_PAGE_SIZE) + (section.includes("<w:pgMar") ? "" : DEFAULT_PAGE_MARGIN);
    if (missing === "") return section;
    return section.endsWith("/>") ? `${section.slice(0, -2)}>${missing}</w:sectPr>` : section.replace(/<\/w:sectPr>$/, `${missing}</w:sectPr>`);
  };
  if (!/<w:sectPr\b/.test(xml)) return xml.replace(/<\/w:body>/, `<w:sectPr>${DEFAULT_PAGE_SIZE}${DEFAULT_PAGE_MARGIN}</w:sectPr></w:body>`);
  return xml.replace(SECTION_RE, fill);
}

/** 머리말 · 꼬리말의 PAGE · NUMPAGES 필드 결과를 표지 글자로 - 그리개는 저장된 결과(대개 1)를 그리고 fldSimple은 버린다 */
export function markPageFields(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  let changed = false;
  for (const field of [...doc.getElementsByTagNameNS(W, "fldSimple")]) {
    const token = readPageToken(field.getAttributeNS(W, "instr") ?? "");
    if (token === null) continue;
    const firstRun = field.getElementsByTagNameNS(W, "r").item(0);
    const run = doc.createElementNS(W, "w:r");
    const props = firstRun?.getElementsByTagNameNS(W, "rPr").item(0);
    if (props) run.append(props.cloneNode(true));
    const text = doc.createElementNS(W, "w:t");
    text.textContent = token;
    run.append(text);
    field.replaceWith(run);
    changed = true;
  }
  // 복합 필드: begin → instrText(코드) → separate → 결과 글자 → end. 안쪽 필드가 이긴다
  const stack: { code: string; token: string | null; inResult: boolean; wrote: boolean }[] = [];
  for (const run of [...doc.getElementsByTagNameNS(W, "r")]) {
    for (let child = run.firstElementChild; child !== null; child = child.nextElementSibling) {
      if (child.namespaceURI !== W) continue;
      const top = stack.at(-1);
      if (child.localName === "fldChar") {
        const kind = child.getAttributeNS(W, "fldCharType");
        if (kind === "begin") stack.push({ code: "", token: null, inResult: false, wrote: false });
        else if (kind === "separate" && top) Object.assign(top, { inResult: true, token: readPageToken(top.code) });
        else if (kind === "end") stack.pop();
      } else if (child.localName === "instrText" && top && !top.inResult) {
        top.code += child.textContent ?? "";
      } else if (child.localName === "t" && top?.inResult && top.token !== null) {
        child.textContent = top.wrote ? "" : top.token;
        top.wrote = true;
        changed = true;
      }
    }
  }
  return changed ? new XMLSerializer().serializeToString(doc) : xml;
}

function readPageToken(code: string): string | null {
  const name = code.trim().split(/\s+/, 1)[0]?.toUpperCase();
  if (name === "PAGE") return PAGE_TOKEN;
  if (name === "NUMPAGES") return NUMPAGES_TOKEN;
  return null;
}

/** 글이 아닌 표지인가 - 도형 그림 자리(lib/original-drawing-model)는 책갈피여도 내용이다 */
function isSilent(el: Element): boolean {
  if (el.localName === "bookmarkStart") return !(el.getAttributeNS(W, "name") ?? "").startsWith(DRAWING_MARK_PREFIX);
  return /^(?:pPr|rPr|bookmarkEnd|proofErr)$/.test(el.localName);
}

/** 그리개가 아무것도 그리지 않는 것 - 메모 · 지운 글 · 옮긴 글의 범위. 나눔 앞에 있어도 글로 치지 않는다 */
const UNDRAWN_RE = /^(?:comment(?:RangeStart|RangeEnd|Reference)|perm(?:Start|End)|move(?:From|To)Range(?:Start|End)|moveFrom|del)$/;

/** 필드 코드가 든 run인가 - 그리개는 이런 run을 통째로 버린다(그 안의 쪽 나눔에서는 나눈다) */
const isFieldRun = (run: Element) => [...run.children].some((part) => part.localName === "fldChar" || part.localName === "instrText");

const isPageBreak = (el: Element) => el.localName === "br" && el.getAttributeNS(W, "type") === "page";

/**
 * 쪽 나눔으로 시작하고 그 뒤에 내용이 이어지는 문단에 심을 책갈피 - Word가 저장해 둔 나눔(soft) · 사람이 넣은 나눔(hard) · 저장해 둔 나눔 뒤에 사람이 넣은 나눔뿐(void).
 * run은 나눔이 든 run. 구역을 끝내는 문단은 뺀다 - 앞뒤 쪽의 구역(머리말)이 다르다.
 */
function readPageLead(p: Element): { mark: string; run: Element } | null {
  if ([...p.children].some((child) => child.localName === "pPr" && child.getElementsByTagNameNS(W, "sectPr").length > 0)) return null;
  const isBreak = (part: Element) => part.localName === "lastRenderedPageBreak" || isPageBreak(part);
  const parts = [...p.children]
    .filter((child) => !isSilent(child) && !UNDRAWN_RE.test(child.localName))
    .flatMap((run) => {
      const isField = isFieldRun(run);
      const inner = run.localName === "r" ? [...run.children].filter((part) => isBreak(part) || (!isField && !isSilent(part) && !UNDRAWN_RE.test(part.localName))) : [run];
      return inner.map((part) => ({ run, part }));
    });
  if (parts.length < 2) return null;
  const [first, second] = parts;
  // 그리개는 문단의 첫 나눔에서만, 문단 바로 아래 run에 있을 때만 나눈다
  const broken = parts.find(({ run, part }) => run !== part && isBreak(part));
  if (broken !== undefined && broken !== first) return broken === parts.at(-1) ? null : { mark: `${MID_BREAK_MARK}${isPageBreak(broken.part) ? "manual" : "auto"}_`, run: broken.run };
  if (isPageBreak(first.part)) return { mark: HARD_LEAD_MARK, run: first.run };
  if (first.part.localName !== "lastRenderedPageBreak") return null;
  if (!isPageBreak(second.part)) return { mark: SOFT_LEAD_MARK, run: first.run };
  return { mark: parts.length === 2 ? VOID_LEAD_MARK : HARD_LEAD_MARK, run: first.run };
}

function buildBookmark(doc: Document, name: string, id: number): Element[] {
  const start = doc.createElementNS(W, "w:bookmarkStart");
  start.setAttributeNS(W, "w:id", String(id));
  start.setAttributeNS(W, "w:name", name);
  const end = doc.createElementNS(W, "w:bookmarkEnd");
  end.setAttributeNS(W, "w:id", String(id));
  return [start, end];
}

/** 문단 속성마다 문단 첫머리에 책갈피를 심고 formats에 더한다. 심은 수를 돌려준다 */
function plantFormats(doc: Document, read: readonly (ParagraphFormat | null)[], formats: ParagraphFormat[]): number {
  let planted = 0;
  [...doc.getElementsByTagNameNS(W, "p")].forEach((p, index) => {
    const format = read[index];
    if (format === null || format === undefined) return;
    const mark = buildBookmark(doc, `${FORMAT_MARK}${formats.length}`, 990_000_000 + formats.length);
    formats.push(format);
    const props = [...p.children].find((child) => child.localName === "pPr");
    if (props === undefined) p.prepend(...mark);
    else props.after(...mark);
    planted += 1;
  });
  return planted;
}

/** 머리말 · 꼬리말의 탭 자리 - 왼쪽 · 가운데 · 오른쪽으로 나눈 꼬리말이 대개 탭이다 */
function markBandTabs(xml: string, reader: FormatReader, formats: ParagraphFormat[]): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const read = reader.readPart(doc, false).map((format) => (format?.tabs === undefined ? null : { tabs: format.tabs }));
  return plantFormats(doc, read, formats) > 0 ? new XMLSerializer().serializeToString(doc) : xml;
}

/** 글 없는 문단의 문단 기호 크기(반 포인트) - 적혀 있지 않으면 null */
function readBlankSize(p: Element): string | null {
  const pick = (el: Element | undefined, name: string) => [...(el?.children ?? [])].find((child) => child.localName === name);
  const size = pick(pick(pick(p, "pPr"), "rPr"), "sz")?.getAttributeNS(W, "val") ?? "";
  return /^\d+$/.test(size) ? size : null;
}

/**
 * 그린 뒤 찾을 자리에 책갈피를 심는다 - 쪽 나눔으로 시작하는 본문 문단의 앞뒤(joinPageLeads), 각주 참조(readPageNotes), 글 없는 문단의 문단 기호 크기(fitLineHeights).
 * 그리개가 버린 문단 속성(formats에 더한다). 표 안의 쪽 나눔은 그리개가 나누지 않아 뺀다.
 */
export function markPaperPlaces(xml: string, reader?: FormatReader, formats: ParagraphFormat[] = []): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  let count = 0;
  const build = (name: string): Element[] => {
    count += 1;
    return buildBookmark(doc, name, 980_000_000 + count);
  };
  if (reader !== undefined) count += plantFormats(doc, reader.readPart(doc, true), formats);
  for (const p of [...doc.getElementsByTagNameNS(W, "p")]) {
    if ([...p.children].every(isSilent)) {
      const size = readBlankSize(p);
      if (size !== null) p.append(...build(`${BLANK_MARK}${size}_${count}`));
      continue;
    }
    if (p.parentElement?.localName === "tc" || p.parentElement?.localName === "txbxContent") continue;
    const lead = readPageLead(p);
    if (lead === null) continue;
    const key = count;
    lead.run.before(...build(`${lead.mark}${key}`));
    lead.run.after(...build(`${LEAD_REST_MARK}${key}`));
  }
  for (const ref of [...doc.getElementsByTagNameNS(W, "footnoteReference")]) {
    if (ref.parentElement?.localName === "r") ref.parentElement.before(...build(`${NOTE_MARK}${count}`));
  }
  return count > 0 ? new XMLSerializer().serializeToString(doc) : xml;
}

/** 머리 반복 줄(w:trPr/w:tblHeader가 켜진 줄)의 첫 문단에 책갈피 - 그린 뒤 그 줄에 HEAD_ROW_CLASS를 단다 */
export function markHeaderRows(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  let count = 0;
  for (const flag of [...doc.getElementsByTagNameNS(W, "tblHeader")]) {
    const value = flag.getAttributeNS(W, "val");
    if (value === "0" || value === "false" || value === "off") continue;
    const row = flag.parentElement?.parentElement;
    const p = row?.localName === "tr" ? row.getElementsByTagNameNS(W, "p").item(0) : null;
    if (!p) continue;
    const mark = doc.createElementNS(W, "w:bookmarkStart");
    mark.setAttributeNS(W, "w:id", String(990_000_000 + count));
    mark.setAttributeNS(W, "w:name", `${HEAD_ROW_MARK}${count}`);
    const end = doc.createElementNS(W, "w:bookmarkEnd");
    end.setAttributeNS(W, "w:id", String(990_000_000 + count));
    p.append(mark, end);
    count += 1;
  }
  return count > 0 ? new XMLSerializer().serializeToString(doc) : xml;
}

// 그리개 CSS는 그림자 뿌리 안에만 붙는다(openOriginalRoot) - 앱으로 새어 나가지 않는 경계는 그림자 뿌리다.
// 여기서는 바깥 자원을 받으러 가는 규칙과 그림자 뿌리 밖(:host)을 건드리는 규칙만 거른다. 판정은 브라우저가 다시 쓴 cssText로.
const STYLE_RULE = 1;
const FONT_FACE_RULE = 5;
const CSS_ESCAPE_RE = /\\([0-9a-fA-F]{1,6}\s?|[^\n0-9a-fA-F])/g;
// url( 인자 - 따옴표 둘 · 따옴표 없음
const CSS_URL_RE = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)\s"']*))\s*\)/gi;
const SAFE_URL_RE = /^(?:blob|data):/i;
// 주소를 품을 수 있는 다른 꼴 - src( 는 함수만(@font-face의 src: 서술자는 아니다)
const FETCHING_RE = /image-set\(|cross-fade\(|element\(|(?:^|[^\w-])src\(|@import/i;
const QUOTED_RE = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g;

/** CSS 이스케이프(\72 · \r)를 글자로 푼다 - `u\rl(`처럼 숨긴 꼴도 같은 검사에 걸리게 */
function decodeCssEscapes(text: string): string {
  return text.replace(CSS_ESCAPE_RE, (_, escape: string) => {
    const hex = escape.trim();
    if (/^[0-9a-fA-F]+$/.test(hex)) {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "�";
    }
    return escape;
  });
}

/** 규칙이 바깥 자원을 받으러 가지 않는가 - url()은 blob:/data:만, 꼴을 못 읽은 url(·주소를 품는 함수·@import·`//`가 든 글자열은 안 된다 */
function isLocalOnly(cssText: string): boolean {
  const text = decodeCssEscapes(cssText);
  let urls = 0;
  for (const match of text.matchAll(CSS_URL_RE)) {
    urls += 1;
    if (!SAFE_URL_RE.test((match[1] ?? match[2] ?? match[3] ?? "").trim())) return false;
  }
  if ((text.match(/url\(/gi)?.length ?? 0) !== urls) return false;
  const rest = text.replace(CSS_URL_RE, "");
  if (FETCHING_RE.test(rest)) return false;
  return !(rest.match(QUOTED_RE) ?? []).some((quoted) => quoted.includes("//"));
}

function isAllowedRule(rule: CSSRule): boolean {
  if (!isLocalOnly(rule.cssText)) return false;
  if (rule.type === FONT_FACE_RULE) {
    // 글꼴은 주소(src)가 있고 모두 blob:/data:일 때만 - 주소 없는 @font-face는 쓸모가 없으니 닫힌 쪽으로 버린다
    const src = (rule as CSSFontFaceRule).style.getPropertyValue("src");
    return /url\(/i.test(src) && isLocalOnly(src);
  }
  // @import · @media · @keyframes · @page … 는 그리개가 내지 않는다. :host는 그림자 뿌리 밖의 주인 요소를 꾸민다
  return rule.type === STYLE_RULE && !/:host|::slotted/i.test((rule as CSSStyleRule).selectorText);
}

/** CSS 글을 문서에 붙이지 않고 규칙으로 읽는다 - 만든 시트(replaceSync)는 @import를 버리고 받지 않는다, 없으면 비활성 문서에서 */
function readCssRules(text: string, owner: Document): CSSRule[] | null {
  if (typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      return [...sheet.cssRules];
    } catch {
      // 만든 시트를 못 쓰는 환경 - 아래 비활성 문서로 읽는다
    }
  }
  const inert = owner.implementation.createHTMLDocument("");
  const probe = inert.createElement("style");
  probe.textContent = text;
  inert.head.append(probe);
  return probe.sheet === null ? null : [...probe.sheet.cssRules];
}

/**
 * 그리개가 styleHost에 넣은 <style>을 다시 쓴다(textContent) - 올린 문서에서 만든 CSS를 믿지 않는다.
 * 바깥 자원을 받는 규칙 · :host 규칙 · 규칙이 아닌 것(@import 등)을 버리고 버린 규칙 수를 돌려준다. 문서에 붙이기 전에 부른다.
 */
export function scopeRenderedStyles(styleHost: HTMLElement): number {
  let dropped = 0;
  for (const style of styleHost.querySelectorAll("style")) {
    const text = style.textContent ?? "";
    const rules = readCssRules(text, styleHost.ownerDocument);
    if (rules === null) {
      if (text.trim() !== "") dropped += 1;
      style.textContent = "";
      continue;
    }
    const kept = rules.filter(isAllowedRule);
    dropped += rules.length - kept.length;
    style.textContent = scaleLineHeights(kept.map((rule) => rule.cssText).join("\n"));
  }
  return dropped;
}

// 그림자 뿌리 안의 앱 모양 - 색은 바깥에서 물려받는 토큰(var(--…))만. 종이는 다크 테마에서도 흰색(--ov-paper)
const OV_SHADOW_CSS = `
:host { display: block; }
${buildTypeCss(OV_CLASS)}
${SPLIT_CSS}div.${OV_CLASS}-wrapper { background: transparent; padding: 16px 16px 0; }
div.${OV_CLASS}-wrapper > section.${OV_CLASS} { background: var(--ov-paper); box-shadow: var(--shadow-1); margin-bottom: 16px; }
/* 칠은 글자 밖으로 4px 번지고(그림자라 배치 · 쪽 나누기를 흔들지 않는다) 막대는 그 바깥 왼쪽 3px - 안쪽 막대는 첫 글자를 덮었다 */
.is-ov-picked { background-color: var(--ov-paint) !important; box-shadow: 0 0 0 4px var(--ov-paint), -7px 0 0 0 var(--sheet-accent); }
/* 옅은 칠(To-be 판의 가리킨 추천 · 고른 섹션, D22) - 막대 없이 바탕만 반쯤. 진한 칠(보낸 곳)과 겹치면 진한 쪽만 */
.is-ov-soft { background-color: var(--ov-paint-soft) !important; box-shadow: 0 0 0 4px var(--ov-paint-soft); }
/* 자동 번호는 서버가 줄에서 읽은 값만 - 그리개 번호(카운터)는 끄고 짝지어진 문단만 같은 ::before 자리에 그 값을(그리개의 글꼴 · 들여쓰기는 그대로) */
p.${AUTONUM_CLASS}::before { content: none !important; }
p.${AUTONUM_CLASS}[data-ov-num]::before { content: attr(data-ov-num) !important; }
.is-ov-flash { animation: ov-flash 700ms var(--ease-exit) both; }
/* 호버 연결(D24) - 다른 판에서 짚은 묶음의 문단은 점선 테 + 아주 옅은 칠(고른 칠과 다른 모양). 짚기 자리 문단은 누르면 커서가 그 묶음으로 */
.is-ov-linked { outline: 1px dashed var(--sheet-accent); outline-offset: 1px; background-image: linear-gradient(var(--ov-link), var(--ov-link)); }
[data-hv] { cursor: pointer; }
/* 종이에서 누른 숨은 줄 - 점선 상자 + 빗금과 "Hidden · Show" 꼬리표. 꼬리표는 제 글 끝을 덮고(표 칸은 좁아 아래에 건다), 종이 배율과 상관없이 제 크기 */
.is-ov-hidden { position: relative; outline: 1.5px dashed var(--sheet-line-medium); outline-offset: 3px; background-image: repeating-linear-gradient(135deg, transparent 0 5px, color-mix(in oklab, var(--sheet-ink) 9%, transparent) 5px 6px); }
.sopa-ov-hidden-tag { position: absolute; right: 0; top: 50%; z-index: 3; display: inline-flex; align-items: center; gap: 6px; padding: 2px 3px 2px 8px; border-radius: 4px; background: var(--sheet-head-bg); color: var(--sheet-head-ink); font: 500 11px / 18px var(--font-ui); letter-spacing: 0; text-indent: 0; white-space: nowrap; zoom: calc(1 / var(--ov-zoom, 1)); transform: translateY(-50%); }
td.is-ov-hidden > .sopa-ov-hidden-tag { top: 100%; right: auto; left: 0; transform: none; }
.sopa-ov-hidden-tag > button { padding: 0 7px; border: 0; border-radius: 3px; background: var(--sheet-head-ink); color: var(--sheet-head-bg); font: 600 11px / 18px var(--font-ui); cursor: pointer; }
.sopa-ov-hidden-tag > button:hover { background: var(--sheet-band-tobe); }
@keyframes ov-flash { 0%, 30% { outline: 3px solid var(--sheet-accent); outline-offset: 9px; } 100% { outline: 3px solid transparent; outline-offset: 9px; } }
.${UNRENDERABLE_CLASS} { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; overflow: hidden; vertical-align: middle; padding: 2px; border: 1px solid var(--sheet-line-thin); background: repeating-linear-gradient(45deg, transparent 0 6px, var(--sheet-rail) 6px 8px); color: var(--sheet-ink); font: 600 10px / 1.2 var(--font-ui); text-align: center; white-space: normal; }
/* 도형 흐름도(간이 그림) - 크기는 쪽 나누기 전에 박은 그림 크기, 칸이 좁으면 비율대로 줄어든다. 꼬리표는 오른쪽 위에 흐리게(올리면 설명) */
.${DRAWING_CLASS} { position: relative; display: inline-block; box-sizing: border-box; max-width: 100%; height: auto; overflow: hidden; vertical-align: bottom; }
.${DRAWING_CLASS}[data-state="loading"] { border: 1px dashed var(--sheet-line-thin); }
.${DRAWING_CLASS} > img { display: block; width: 100%; height: 100%; }
.${DRAWING_CLASS}.${UNRENDERABLE_CLASS} { display: inline-flex; flex-direction: column; gap: 6px; }
.${DRAWING_TAG_CLASS} { position: absolute; top: 4px; right: 4px; padding: 0 5px; border: 1px solid var(--sheet-line-thin); border-radius: 3px; background: var(--ov-paper); color: var(--sheet-ink); font: 500 10px / 16px var(--font-ui); opacity: 0.55; cursor: help; }
.${DRAWING_TAG_CLASS}:hover, .${DRAWING_TAG_CLASS}:focus-visible { opacity: 1; }
.${DRAWING_DOWNLOAD_CLASS} { padding: 2px 8px; border: 1px solid var(--sheet-line-thin); border-radius: 4px; background: var(--ov-paper); color: var(--sheet-ink); font: 600 11px / 1.4 var(--font-ui); cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .is-ov-flash { animation: none; } }
`;

/**
 * host에 그림자 뿌리를 열고(이미 있으면 비우고) 앱 모양 시트 · 그리개 <style> 자리 · 그릴 자리를 둔다.
 * 그리개 CSS는 이 뿌리 밖(앱)에 닿지 않고 앱 CSS도 안으로 들어오지 않는다. 표지는 root.getElementById로 찾는다.
 */
export function openOriginalRoot(host: HTMLElement, kept?: { styles: HTMLElement; body: HTMLElement }): { root: ShadowRoot; styles: HTMLElement; body: HTMLElement } {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const doc = host.ownerDocument;
  // kept = 전에 그려 둔 칸 둘 - 칸 · 창을 닫았다 열어 새 host가 생겨도 그린 DOM을 옮겨 붙인다(다시 그리지 않는다)
  const styles = kept?.styles ?? doc.createElement("div");
  const body = kept?.body ?? doc.createElement("div");
  const appStyle: Node[] = [];
  if ("adoptedStyleSheets" in root && typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(OV_SHADOW_CSS);
    root.adoptedStyleSheets = [sheet];
  } else {
    // 만든 시트를 못 쓰는 환경 - 그리개 <style> 뒤에 두어 같은 무게면 이긴다
    const style = doc.createElement("style");
    style.textContent = OV_SHADOW_CSS;
    appStyle.push(style);
  }
  root.replaceChildren(styles, ...appStyle, body);
  return { root, styles, body };
}

/** 올린 문서 안의 링크는 http(s) · 문서 안 #만 남긴다 - javascript: · file: · data: 는 href를 지우고 글은 둔다 */
export function stripUnsafeLinks(root: HTMLElement): void {
  for (const link of root.querySelectorAll("a[href]")) {
    if (!SAFE_HREF_RE.test((link.getAttribute("href") ?? "").trim())) link.removeAttribute("href");
  }
}

const DATA_BASE64_RE = /^data:[^,]*;base64,([\s\S]*)$/i;
// 메타파일 하나에 쓰는 최대 시간(ms) - 넘으면 빗금 상자로 물러난다(아주 큰 Visio 도면이 원본 보기를 붙잡지 않게)
const METAFILE_TIMEOUT_MS = 5000;
// 2배로 그린다 - 칸 폭 배율(zoom)로 키워 봐도 흐리지 않게
const METAFILE_DPI_SCALE = 2;

function decodeDataUri(src: string): ArrayBuffer | null {
  const match = DATA_BASE64_RE.exec(src.trim());
  if (match === null) return null;
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** EMF 머리(" EMF" 표식)와 WMF(자리 지정 머리 또는 형식 0001/0002)를 바이트로 알아본다 - MIME은 믿지 않는다 */
function isMetafile(view: DataView): boolean {
  if (view.byteLength >= 44 && view.getUint32(0, true) === 1 && view.getUint32(40, true) === 0x464d4520) return true;
  if (view.byteLength >= 22 && view.getUint32(0, true) === 0x9ac6cdd7) return true;
  return view.byteLength >= 18 && [1, 2].includes(view.getUint16(0, true)) && view.getUint16(2, true) === 9;
}

/** 메타파일 하나를 PNG data 주소로 - emf-converter(lite)가 Windows GDI · GDI+ 기록을 캔버스에 다시 그린다. 못 그리면 null */
async function drawMetafile(img: HTMLImageElement): Promise<string | null> {
  const buffer = decodeDataUri(img.getAttribute("src") ?? "");
  if (buffer === null || !isMetafile(new DataView(buffer))) return null;
  const { convertMetafileToDataUrl } = await import("emf-converter/lite");
  const png = await convertMetafileToDataUrl(buffer, { dpiScale: METAFILE_DPI_SCALE, timeoutMs: METAFILE_TIMEOUT_MS });
  return png !== null && png.startsWith("data:image/png") ? png : null;
}

/** 메타파일 그림(EMF · WMF)을 같은 img의 PNG로 바꾼다(크기 · 자리 그대로) - 못 그린 것은 그대로 두어 replaceUnrenderable이 빗금 상자로 바꾼다.
 *  결과는 래스터 그림이라 SVG처럼 거를 것이 없다 */
export async function renderMetafiles(root: HTMLElement): Promise<{ drawn: number; failed: number }> {
  const targets = [...root.querySelectorAll("img")].filter((img) => METAFILE_SRC_RE.test(img.getAttribute("src") ?? ""));
  let drawn = 0;
  let failed = 0;
  for (const img of targets) {
    let png: string | null = null;
    try {
      png = await drawMetafile(img);
    } catch {
      png = null; // 깨진 메타파일 · 시간 초과 - 그리기를 멈추지 않고 빗금 상자로 물러난다(실패 수로 알린다)
    }
    if (png === null) {
      failed += 1;
      continue;
    }
    // 2배로 그린 PNG가 제 크기로 커지지 않게 지금 보이는 크기를 못 박는다
    if (img.style.width === "" && img.width > 0) img.style.width = `${img.width}px`;
    if (img.style.height === "" && img.height > 0) img.style.height = `${img.height}px`;
    img.setAttribute("src", png);
    drawn += 1;
  }
  return { drawn, failed };
}

/** 도형 흐름도 상자의 글 - 화면 언어로 그릴 때 한 번 받는다(EMF 상자 글처럼 언어를 바꿔도 다시 그리지 않는다) */
export interface DrawingLabels {
  /** 오른쪽 위 꼬리표(Simplified) */
  tag: string;
  /** 꼬리표에 올리면 보이는 설명 - 맡겨 두는 툴팁(data-tip) */
  tip: string;
  /** 그림의 대체 글 */
  alt: string;
  /** 못 그렸을 때 상자 글 */
  failed: string;
  /** 못 그렸을 때 원본 받기 단추 */
  download: string;
}

/**
 * 그린 원본의 도형 그림 표지(책갈피 span)를 그림 크기(EMU ÷ 9525 px, 칸이 좁으면 비율대로 줄어든다)의 빈 상자로 바꾸고 바꾼 key를 돌려준다.
 * 쪽 나누기(paginateRendered) 전에 부른다 - 그림이 늦게 와도 쪽이 밀리지 않게 크기를 먼저 박는다. 목록에 없는 표지는 지운다.
 */
export function placeDrawingBoxes(root: HTMLElement, drawings: readonly DrawingPlace[]): number[] {
  const byKey = new Map(drawings.map((drawing) => [drawing.key, drawing]));
  const placed: number[] = [];
  for (const mark of root.querySelectorAll(`span[id^="${DRAWING_MARK_PREFIX}"]`)) {
    const key = Number(mark.id.slice(DRAWING_MARK_PREFIX.length));
    const drawing = byKey.get(key);
    if (drawing === undefined || !(drawing.w > 0 && drawing.h > 0)) {
      mark.remove();
      continue;
    }
    const box = mark.ownerDocument.createElement("span");
    box.className = DRAWING_CLASS;
    box.dataset.ovDrawing = String(key);
    box.dataset.state = "loading";
    box.setAttribute("data-testid", `original-drawing-${key}`);
    box.style.width = `${Math.round(drawing.w / EMU_PER_PX)}px`;
    box.style.setProperty("aspect-ratio", `${drawing.w} / ${drawing.h}`);
    mark.replaceWith(box);
    placed.push(key);
  }
  return placed;
}

/** 받아 둔 그림 주소(blob:)와 받기를 끊는 손잡이 - 그려 둔 원본을 버릴 때 releaseDrawingFill로 함께 거둔다 */
export interface DrawingFill {
  urls: string[];
  controller: AbortController;
}

export function createDrawingFill(): DrawingFill {
  return { urls: [], controller: new AbortController() };
}

/** 받기를 끊고 만든 그림 주소를 모두 거둔다 - 그 원본의 상자는 더 보이지 않는다 */
export function releaseDrawingFill(fill: DrawingFill): void {
  fill.controller.abort();
  for (const url of fill.urls) URL.revokeObjectURL(url);
  fill.urls.length = 0;
}

function showDrawingImage(box: HTMLElement, key: number, url: string, labels: DrawingLabels): void {
  const doc = box.ownerDocument;
  const img = doc.createElement("img");
  img.src = url;
  img.alt = labels.alt;
  const tag = doc.createElement("span");
  tag.className = DRAWING_TAG_CLASS;
  tag.textContent = labels.tag;
  // 그림자 뿌리 안이라 React 툴팁을 둘 수 없다 - 감싼 부품(original-view)의 맡겨 두는 툴팁이 data-tip을 읽는다. 키보드로도 닿게 초점을 받는다
  tag.dataset.tip = labels.tip;
  tag.tabIndex = 0;
  tag.setAttribute("data-testid", `original-drawing-${key}-tag`);
  box.replaceChildren(img, tag);
  box.dataset.state = "ready";
}

/** 못 그린 그림 - 같은 크기의 빗금 상자(메타파일 실패 상자와 같은 꼴) + 글 + 원본 받기 단추 */
export function showDrawingFailed(box: HTMLElement, key: number, labels: DrawingLabels): void {
  const doc = box.ownerDocument;
  const text = doc.createElement("span");
  text.textContent = labels.failed;
  const button = doc.createElement("button");
  button.type = "button";
  button.className = DRAWING_DOWNLOAD_CLASS;
  button.setAttribute(DRAWING_DOWNLOAD_ATTR, "");
  button.setAttribute("data-testid", `original-drawing-${key}-download`);
  button.textContent = labels.download;
  box.classList.add(UNRENDERABLE_CLASS);
  box.replaceChildren(text, button);
  box.dataset.state = "failed";
}

/**
 * 상자마다 서버가 다시 그린 PNG를 받아 넣는다(문서 차례로 하나씩 - 그림 하나에 서버 100~200ms). 못 받으면(404 drawing_not_found · 끊김) 그 상자만 실패 꼴.
 * 같은 key의 상자(복제한 머리말 · 꼬리말)는 함께 채운다. fill이 끊기면(그려 둔 원본을 버림) 멈추고 주소를 더 만들지 않는다.
 */
export async function fillDrawingImages(root: HTMLElement, load: (key: number, signal: AbortSignal) => Promise<Blob>, fill: DrawingFill, labels: DrawingLabels): Promise<void> {
  const { signal } = fill.controller;
  const keys = [...new Set([...root.querySelectorAll<HTMLElement>("[data-ov-drawing]")].map((box) => Number(box.dataset.ovDrawing)))];
  for (const key of keys) {
    if (signal.aborted) return;
    let url: string | null = null;
    try {
      const blob = await load(key, signal);
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      fill.urls.push(url);
    } catch (error) {
      if (signal.aborted) return;
      // 못 그린 그림(404) · 끊긴 받기 - 원본 보기는 멈추지 않고 그 상자만 실패 꼴로(오류는 상자 글이 알린다)
      console.warn("drawing png failed", { key, error });
    }
    for (const box of root.querySelectorAll<HTMLElement>(`[data-ov-drawing="${key}"]`)) {
      if (url === null) showDrawingFailed(box, key, labels);
      else showDrawingImage(box, key, url, labels);
    }
  }
}

/** 누른 곳이 도형 그림 실패 상자의 원본 받기 단추인가 - 그림자 뿌리 밖에서는 target이 host로 바뀌어 composedPath로 본다 */
export function isDrawingDownloadClick(event: Event): boolean {
  return event.composedPath().some((node) => node instanceof Element && node.hasAttribute(DRAWING_DOWNLOAD_ATTR));
}

/** 브라우저가 그리지 못하는 메타파일 그림을 같은 크기의 빗금 상자 + 글로 바꾸고 바꾼 수를 돌려준다 */
export function replaceUnrenderable(root: HTMLElement, label: string): number {
  let count = 0;
  for (const img of root.querySelectorAll("img")) {
    if (!METAFILE_SRC_RE.test(img.getAttribute("src") ?? "")) continue;
    const box = img.ownerDocument.createElement("span");
    box.className = UNRENDERABLE_CLASS;
    box.style.width = img.style.width || (img.width > 0 ? `${img.width}px` : "");
    box.style.height = img.style.height || (img.height > 0 ? `${img.height}px` : "");
    box.textContent = label;
    img.replaceWith(box);
    count += 1;
  }
  return count;
}

function isFloating(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  return style.position === "absolute" || style.position === "fixed" || (style.cssFloat !== "" && style.cssFloat !== "none");
}

function listRows(table: HTMLElement): HTMLElement[] {
  return [...table.querySelectorAll<HTMLElement>(":scope > tr, :scope > tbody > tr, :scope > thead > tr")];
}

/** 복제한 머리말 · 꼬리말의 id를 지운다 - 표지 id가 문서에 하나만 있어야 따라가기가 첫 장으로 간다 */
function cloneWithoutIds(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const withId of copy.querySelectorAll("[id]")) withId.removeAttribute("id");
  return copy;
}

/** 넘치는 표를 줄에서 자른다 - 잘린 뒤 줄들은 같은 열 폭(colgroup)의 새 표로, 문서가 머리 반복을 켰으면 머리 줄을 되풀이 */
function splitTable(table: HTMLElement, firstRoom: number, usable: number, notes: PageNotes | null): HTMLElement | null {
  const rows = listRows(table);
  let heads = 0;
  while (heads < rows.length && rows[heads].classList.contains(HEAD_ROW_CLASS)) heads += 1;
  let noted = 0; // 여기까지의 줄이 부른 각주 높이 - 각주도 그 쪽의 자리를 먹는다
  const [cut] = planRowBreaks(
    rows.map((row) => {
      noted += readNotesHeight(notes, row);
      return row.offsetTop + row.offsetHeight + noted;
    }),
    firstRoom,
    usable,
  );
  if (cut === undefined || cut <= heads) return null;
  carryMergedCells(rows, cut);
  const carry = table.cloneNode(false) as HTMLElement;
  for (const col of table.querySelectorAll(":scope > colgroup")) carry.append(col.cloneNode(true));
  const headCopies = rows.slice(0, heads).map((head) => cloneWithoutIds(head) as HTMLElement);
  clampRowSpans(headCopies);
  carry.append(...headCopies);
  carry.append(...rows.slice(cut));
  return carry;
}

/** 바깥 여백까지 든 높이 */
function readOuterHeight(el: HTMLElement): number {
  const style = getComputedStyle(el);
  return el.offsetHeight + (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0);
}

/** 한 장의 각주 - refs(본문의 참조 자리)와 items(아래 목록)는 같은 차례 */
type PageNotes = { list: HTMLOListElement; refs: Element[]; items: HTMLElement[]; heights: number[] };

function readPageNotes(page: HTMLElement): PageNotes | null {
  const refs = [...page.querySelectorAll(`:scope > article span[id^="${NOTE_MARK}"]`)];
  const list = refs.length === 0 ? null : page.querySelector<HTMLOListElement>(":scope > ol");
  const items = [...(list?.children ?? [])] as HTMLElement[];
  if (list === null || items.length !== refs.length) return null;
  return { list, refs, items, heights: items.map(readOuterHeight) };
}

/** 그 요소 안의 참조가 부른 각주 높이 */
function readNotesHeight(notes: PageNotes | null, el: Element): number {
  return notes === null ? 0 : notes.refs.reduce((sum, ref, index) => (el.contains(ref) ? sum + notes.heights[index] : sum), 0);
}

/** 문단의 이 자리(문단 위에서 잰 px)까지 부른 각주 높이 */
function readNotesAbove(notes: PageNotes | null, p: HTMLElement, bottom: number): number {
  if (notes === null) return 0;
  const base = p.getBoundingClientRect();
  const limit = base.top + bottom * readScale(p, base);
  return notes.refs.reduce((sum, ref, index) => (p.contains(ref) && ref.getBoundingClientRect().top < limit ? sum + notes.heights[index] : sum), 0);
}

/** 참조가 다음 장으로 간 각주를 따라 옮긴다 - 합친 칸의 글만 넘어가면 가운데 각주만 갈 수도 있어 번호는 저마다 적는다 */
function moveNotes(notes: PageNotes, next: HTMLElement): void {
  const pairs = notes.refs.map((ref, index) => ({ ref, item: notes.items[index] as HTMLLIElement }));
  pairs.forEach(({ item }, index) => {
    if (!item.hasAttribute("value")) item.value = notes.list.start + index;
  });
  const moved = pairs.filter(({ ref }) => next.contains(ref)).sort((a, b) => (a.ref.compareDocumentPosition(b.ref) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  if (moved.length === 0) return;
  const list = notes.list.cloneNode(false) as HTMLOListElement;
  list.start = moved[0].item.value;
  list.append(...moved.map(({ item }) => item));
  next.append(list);
  if (notes.list.childElementCount === 0) notes.list.remove();
}

/** 종이 높이를 넘는 장 하나를 둘로 - 새 장을 돌려준다(나눌 것이 없으면 null) */
function splitPage(page: HTMLElement): HTMLElement | null {
  const paper = readCssLength(page.style.minHeight);
  const notes = readPageNotes(page);
  // 여백보다 큰 머리말 · 꼬리말은 본문을 밀어낸다(그리개가 여백만큼 음수 여백을 줘서, 넘친 만큼만 남는다). 각주 목록의 제 여백도 뺀다
  const bands = [...page.querySelectorAll<HTMLElement>(":scope > header, :scope > footer")].reduce((sum, band) => sum + Math.max(0, readOuterHeight(band)), 0);
  const noteGap = notes === null ? 0 : Number.parseFloat(getComputedStyle(notes.list).marginTop) + Number.parseFloat(getComputedStyle(notes.list).marginBottom) || 0;
  const usable = paper - (readCssLength(page.style.paddingTop) || 0) - (readCssLength(page.style.paddingBottom) || 0) - bands - noteGap;
  if (!(usable > 0)) return null;
  const kids = listArticles(page).flatMap((article) => [...article.children]) as HTMLElement[];
  // 바깥 여백까지 잰다 - 장 첫 문단의 위 여백(제목 앞 간격)과 끝 문단의 아래 여백도 종이 높이를 먹는다(빼면 장이 한 줄쯤 길어졌다)
  // 각주는 부른 문단과 같은 장에 서니 그 문단의 높이로 친다 - 뒤 문단은 그만큼 내려간 것으로
  let noted = 0;
  const boxes: FlowBox[] = kids.map((kid) => {
    const style = getComputedStyle(kid);
    const top = kid.offsetTop - (Number.parseFloat(style.marginTop) || 0) + noted;
    noted += readNotesHeight(notes, kid);
    return { top, bottom: kid.offsetTop + kid.offsetHeight + (Number.parseFloat(style.marginBottom) || 0) + noted, floating: isFloating(kid) };
  });
  const flow = boxes.filter((box) => !box.floating);
  if (flow.length === 0) return null;
  const start = flow[0].top;
  const over = boxes.findIndex((box) => !box.floating && box.bottom - start > usable + PAGE_SLACK_PX);
  if (over < 0) return null;

  let moving: HTMLElement[] | null = null;
  const overKid = kids[over];
  if (overKid.tagName === "TABLE") {
    const carry = splitTable(overKid, start + usable - boxes[over].top, usable, notes);
    if (carry !== null) {
      overKid.after(carry); // 같은 article 안 - 아래에서 함께 옮긴다
      moving = [carry, ...kids.slice(over + 1)];
    }
  }
  if (overKid.tagName === "P") {
    const isAtTop = kids.findIndex((kid, index) => !boxes[index].floating) === over;
    const top = boxes[over].top + (Number.parseFloat(getComputedStyle(overKid).marginTop) || 0);
    const plan = planParagraph(overKid, { room: start + usable - top, usable, isAtTop, readNotes: (bottom) => readNotesAbove(notes, overKid, bottom) });
    if (plan.kind !== "move") {
      if (plan.kind === "cut") overKid.after(cutParagraph(overKid, plan.node, plan.offset));
      // 쪽 끝 문단의 아래 여백은 자리를 먹지 않는다. 아래 여백에 걸친 줄 간격만큼은 당겨 쪽이 길어지지 않게
      overKid.style.setProperty("margin-bottom", `${-plan.over}px`, "important");
      moving = [...(plan.kind === "cut" ? [overKid.nextElementSibling as HTMLElement] : []), ...kids.slice(over + 1)];
      if (plan.kind === "all" && !boxes.slice(over + 1).some((box) => !box.floating)) return null;
    }
  }
  if (moving === null) {
    const [cut] = planPageBreaks(boxes, usable);
    if (cut === undefined) return null;
    moving = kids.slice(cut);
  }

  const next = page.cloneNode(false) as HTMLElement;
  const header = page.querySelector(":scope > header");
  const footer = page.querySelector(":scope > footer");
  if (header) next.append(cloneWithoutIds(header));
  let source: Element | null = null;
  let target: Element | null = null;
  for (const kid of moving) {
    if (kid.parentElement !== source) {
      source = kid.parentElement;
      target = (source as Element).cloneNode(false) as Element;
      next.append(target);
    }
    (target as Element).append(kid);
  }
  // 저절로 넘어간 쪽의 첫 문단은 위 여백을 버린다(Word)
  const lead = moving.find((kid) => !isFloating(kid));
  if (lead?.tagName === "P") lead.style.setProperty("margin-top", "0px", "important");
  if (notes !== null) moveNotes(notes, next);
  if (footer) next.append(cloneWithoutIds(footer));
  page.after(next);
  return next;
}

function fillPageNumbers(page: Element, number: number, total: number): void {
  for (const band of page.querySelectorAll(":scope > header, :scope > footer")) {
    const walker = band.ownerDocument.createTreeWalker(band, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.nodeValue ?? "";
      if (text.includes("⟦")) node.nodeValue = text.replaceAll(PAGE_TOKEN, String(number)).replaceAll(NUMPAGES_TOKEN, String(total));
    }
  }
}

/** 그린 장마다 본문을 종이 높이로 나눠 새 장을 만들고(머리말 · 꼬리말 복제) 쪽 번호를 채운 뒤 전체 장 수를 돌려준다 */
export function paginateRendered(root: HTMLElement): number {
  for (const p of root.querySelectorAll<HTMLElement>(`p.${SAVED_CUT_CLASS}`)) justifyCutLine(p);
  const queue = [...root.querySelectorAll<HTMLElement>(`section.${OV_CLASS}`)];
  for (let page = queue.shift(); page !== undefined; page = queue.shift()) {
    const next = splitPage(page);
    if (next !== null) queue.unshift(next);
  }
  const pages = [...root.querySelectorAll(`section.${OV_CLASS}`)];
  pages.forEach((page, index) => fillPageNumbers(page, index + 1, pages.length));
  return pages.length;
}
