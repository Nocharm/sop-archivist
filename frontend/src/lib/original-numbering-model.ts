// 원본 보기의 목록 번호를 다루는 순수 규칙 - 그리개(docx-preview 0.4.1)가 그리는 자동 번호 중 "번호"인 수준을 가려내고,
// As-is 줄과 짝지어진 문단에 보일 번호(서버가 줄마다 읽어 보낸 `number`)를 읽는다. 그리개의 카운터는 쓰지 않는다 -
// 자유분방한 실제 문서에서 Word와 같게 세는 규칙을 더하지 않고, 번호의 출처를 서버 값 하나로 둔다(2026-12-02 사용자 결정, v2도 그대로).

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

// 번호가 아닌 수준 - 글머리표(그림 글머리표 포함)와 번호 없음
const NON_NUMBER_FORMATS = new Set(["bullet", "none"]);
const LEVEL_NUMBER_RE = /%[1-9]/;
// 번호 뒤 간격(w:suff) - 그리개가 ::before 끝에 붙이는 것과 같은 글자(탭 \9 · 공백 \a0 · 없음), 없으면 Word 기본 탭
const SUFFIX: Record<string, string> = { tab: "\t", space: "\u00a0", nothing: "" };

/**
 * numbering.xml → 자동 번호가 "번호"인 수준들(`<numId>-<ilvl>` → 번호 뒤 간격 글자). 그리개가 문단에 다는 클래스 `sopa-ov-num-<numId>-<ilvl>`와 같은 열쇠다.
 * 수준 정의는 그리개처럼 num이 가리키는 abstractNum에서 읽는다(lvlOverride의 수준 정의는 그리개도 읽지 않는다).
 * 번호 = 수준 글(lvlText)에 수준 번호(%1~%9)가 있고 형식(numFmt, 없으면 decimal)이 bullet · none이 아니다.
 * numStyleLink로 목록 스타일을 따르는 abstractNum은 수준이 없어 그리개가 번호를 그리지 않으니 넣지 않는다.
 */
export function readNumberedLevels(numberingXml: string): Map<string, string> {
  const levels = new Map<string, string>();
  const doc = parseXml(numberingXml);
  if (doc === null) return levels;
  const root = doc.documentElement;
  const byAbstract = new Map<string, Map<string, string>>();
  for (const abstract of childrenNS(root, "abstractNum")) {
    const numbered = new Map<string, string>();
    for (const lvl of childrenNS(abstract, "lvl")) {
      const read = (name: string) => childrenNS(lvl, name)[0]?.getAttributeNS(W, "val") ?? null;
      const text = read("lvlText") ?? "";
      if (NON_NUMBER_FORMATS.has(read("numFmt") ?? "decimal") || !LEVEL_NUMBER_RE.test(text)) continue;
      numbered.set(lvl.getAttributeNS(W, "ilvl") ?? "0", SUFFIX[read("suff") ?? "tab"] ?? SUFFIX.tab);
    }
    byAbstract.set(abstract.getAttributeNS(W, "abstractNumId") ?? "", numbered);
  }
  for (const num of childrenNS(root, "num")) {
    const numId = num.getAttributeNS(W, "numId") ?? "";
    const numbered = byAbstract.get(childrenNS(num, "abstractNumId")[0]?.getAttributeNS(W, "val") ?? "");
    if (numbered === undefined) continue;
    for (const [level, suffix] of numbered) levels.set(`${numId}-${level}`, suffix);
  }
  return levels;
}

type NumberedLine = { id: number; number: string | null };

/**
 * As-is 문서의 줄들(/asis 응답) → 줄 id → 서버가 읽은 번호(`number`, 없으면 null). 화면은 이 값을 그대로 건다 - 번호를 세지 않는다.
 * 싣지 않은 숨은 줄의 번호(`hidden_numbers`)도 - 한글 묶음의 영문 자동 번호 문단이 눈 단추와 상관없이 번호를 갖는다(1차 N1)
 */
export function readLineNumbers(document: { groups: readonly { lines: readonly NumberedLine[] }[]; ungrouped_lines?: readonly NumberedLine[]; hidden_numbers?: readonly NumberedLine[] }): Map<number, string | null> {
  const lines = [...document.groups.flatMap((group) => group.lines), ...(document.ungrouped_lines ?? []), ...(document.hidden_numbers ?? [])];
  return new Map(lines.map((line) => [line.id, line.number]));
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
