// 원본 보기 전에 목록 번호 인스턴스를 Word처럼 맞추는 순수 규칙 - 같은 abstractNum을 가리키는 w:num들을 대표 numId 하나로 바꿔 쓴다.
// docx-preview 0.4.1은 카운터를 numId마다 따로 세지만 Word(와 backend docx_reader의 카운터)는 abstractNum마다 함께 센다 -
// 그대로 그리면 제목 3만 다른 numId인 문서가 `0.28.5`처럼 나왔다(F19). 그리개는 고치지 않고 입력만 맞춘다.

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL_NUMBERING_RE = /\/relationships\/numbering$/;
/** rels에 numbering 대상이 없을 때 Word가 쓰는 자리 */
const DEFAULT_NUMBERING_PART = "word/numbering.xml";

function parseXml(xml: string): Document | null {
  if (xml.trim() === "") return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  return doc.getElementsByTagName("parsererror").length > 0 ? null : doc;
}

function childrenNS(parent: Element, localName: string): Element[] {
  return [...parent.children].filter((child) => child.namespaceURI === W && child.localName === localName);
}

/**
 * numbering.xml → 바꿔 쓸 numId → 대표 numId. 대표는 그 abstractNum을 가리키는 w:num 중 lvlOverride가 없는 가장 작은 numId.
 * lvlOverride가 있는 num(다시 세기) · numStyleLink로 목록 스타일을 따르는 abstractNum(그리개가 수준을 잇지 못한다) ·
 * 없는 abstractNum을 가리키는 num은 넣지 않는다. 대표 자신도 넣지 않는다(바꿀 것만).
 */
export function buildListInstanceMap(numberingXml: string): Map<string, string> {
  const map = new Map<string, string>();
  const doc = parseXml(numberingXml);
  if (doc === null) return map;
  const root = doc.documentElement;
  const joinable = new Set(
    childrenNS(root, "abstractNum")
      .filter((abstract) => childrenNS(abstract, "numStyleLink").length === 0)
      .map((abstract) => abstract.getAttributeNS(W, "abstractNumId") ?? ""),
  );
  const byAbstract = new Map<string, string[]>();
  for (const num of childrenNS(root, "num")) {
    const numId = num.getAttributeNS(W, "numId") ?? "";
    const abstractId = childrenNS(num, "abstractNumId")[0]?.getAttributeNS(W, "val") ?? "";
    if (!/^\d+$/.test(numId) || numId === "0" || !joinable.has(abstractId)) continue;
    if (childrenNS(num, "lvlOverride").length > 0) continue;
    byAbstract.set(abstractId, [...(byAbstract.get(abstractId) ?? []), numId]);
  }
  for (const ids of byAbstract.values()) {
    const [representative, ...rest] = [...ids].sort((a, b) => Number(a) - Number(b));
    for (const id of rest) if (id !== representative) map.set(id, representative);
  }
  return map;
}

/** 부분 XML(본문 · 스타일 · 머리말 · 꼬리말 · 각주 · 미주)의 w:numPr/w:numId/@w:val을 map대로 바꾼다. 바꿀 것이 없으면 같은 글 */
export function rewriteNumIds(xml: string, map: ReadonlyMap<string, string>): string {
  if (map.size === 0 || !xml.includes("numId")) return xml;
  const doc = parseXml(xml);
  if (doc === null) return xml;
  let changed = false;
  for (const el of [...doc.getElementsByTagNameNS(W, "numId")]) {
    if (el.parentElement?.namespaceURI !== W || el.parentElement.localName !== "numPr") continue;
    const next = map.get(el.getAttributeNS(W, "val") ?? "");
    if (next === undefined) continue;
    el.setAttributeNS(W, "w:val", next);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : xml;
}

/** word/_rels/document.xml.rels → numbering 부분의 zip 경로(Target은 word/ 기준, `/`로 시작하면 꾸러미 뿌리 기준). 없으면 word/numbering.xml */
export function findNumberingPart(relsXml: string | null): string {
  const doc = relsXml === null ? null : parseXml(relsXml);
  if (doc === null) return DEFAULT_NUMBERING_PART;
  const rel = [...doc.getElementsByTagName("Relationship")].find(
    (el) => REL_NUMBERING_RE.test(el.getAttribute("Type") ?? "") && el.getAttribute("TargetMode") !== "External",
  );
  const target = rel?.getAttribute("Target")?.trim();
  if (!target) return DEFAULT_NUMBERING_PART;
  const segments = target.startsWith("/") ? target.slice(1).split("/") : ["word", ...target.split("/")];
  const path: string[] = [];
  for (const segment of segments) {
    if (segment === "..") path.pop();
    else if (segment !== "." && segment !== "") path.push(segment);
  }
  return path.length > 0 ? path.join("/") : DEFAULT_NUMBERING_PART;
}
