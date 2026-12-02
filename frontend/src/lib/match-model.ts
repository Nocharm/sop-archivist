// 같은 글 모아 확정(F6) 모델 - 서버가 준 같은 글 후보(Old 단위 ↔ New 문장 짝마다 한 줄, 1:1 · 1:다 · 다:1)를 판의 줄로 묶고,
// 문서마다 나누고, 기본으로 켤 줄을 정하는 순수 함수. 저장은 여러 줄 잇기(multi-link-model planLinkPairs → groups/save 한 요청)가 맡는다.
import type { IdenticalCandidate, IdenticalShape, UnitLang } from "./api-sop";
import type { PlacePreview } from "./place-preview-model";

/** 판의 한 줄 - Old 줄 하나(한/영 짝은 한 줄)와 그 줄이 갈 New 문장들 */
export interface IdenticalLine {
  /** Old 줄 열쇠(classify-model buildRows) */
  rowKey: string;
  /** 같은 글 후보인 그 줄의 단위 - 후보가 온 차례(문서 순) */
  unitIds: number[];
  /** 이을 New 문장 - 1:다면 여럿 */
  targetIds: number[];
  shape: IdenticalShape;
  /** New 표 칸이 섞였다 - 칸 하나만 확정하면 표를 반만 정하게 되어 기본으로 끈다(F5 · 사용자 결정 D5) */
  hasCell: boolean;
  /** 앞머리(번호 · 라벨)를 떼야만 같은 묶음이다(1:다 · 다:1, 형제가 먼저 짝을 맺고 남은 1:1 - 서버 loose) - 설비 번호만 다른 다른 문장일 수 있어 기본으로 끈다 */
  isLoose: boolean;
}

// 한 줄에 모양이 다른 후보가 섞이면(짝의 한글은 1:1, 영어는 1:다) 더 넓은 쪽을 적는다
const SHAPE_RANK: Record<IdenticalShape, number> = { one_to_one: 0, many_to_one: 1, one_to_many: 2 };

/** 후보를 Old 줄마다 한 줄로 - 1:다의 New 여럿과 한/영 짝의 두 단위가 한 줄에 모인다. 줄이 없는 단위(받지 않은 문서 등)는 뺀다 */
export function buildIdenticalLines(candidates: readonly IdenticalCandidate[], rowKeyOf: (unitId: number) => string | undefined): IdenticalLine[] {
  const lines = new Map<string, IdenticalLine>();
  for (const item of candidates) {
    const rowKey = rowKeyOf(item.unit_id);
    if (rowKey === undefined) continue;
    const shape = item.shape ?? "one_to_one";
    const line = lines.get(rowKey) ?? { rowKey, unitIds: [], targetIds: [], shape, hasCell: false, isLoose: false };
    if (!line.unitIds.includes(item.unit_id)) line.unitIds.push(item.unit_id);
    if (!line.targetIds.includes(item.target_id)) line.targetIds.push(item.target_id);
    if (SHAPE_RANK[shape] > SHAPE_RANK[line.shape]) line.shape = shape;
    line.hasCell = line.hasCell || item.parent_target_id != null;
    line.isLoose = line.isLoose || item.loose === true;
    lines.set(rowKey, line);
  }
  return [...lines.values()];
}

/** 기본으로 꺼 두는 줄 - 표 칸 줄(D5)과 앞머리만 다른 줄(loose). 사람이 일부러 켤 때만 담는다 */
function startsOff(line: IdenticalLine): boolean {
  return line.hasCell || line.isLoose;
}

/** 그 줄을 켰나 - 기본은 startsOff가 아닌 줄만 켬, toggled는 사람이 기본을 뒤집은 줄 */
export function isIdenticalLineOn(line: IdenticalLine, toggled: ReadonlySet<string>): boolean {
  return toggled.has(line.rowKey) ? startsOff(line) : !startsOff(line);
}

/** 줄 하나의 체크를 뒤집는다 */
export function toggleIdenticalLine(line: IdenticalLine, toggled: ReadonlySet<string>): Set<string> {
  const next = new Set(toggled);
  if (!next.delete(line.rowKey)) next.add(line.rowKey);
  return next;
}

/** 묶음 머리의 체크 - 모두 켜져 있으면 모두 끄고, 아니면 모두 켠다(다른 묶음은 그대로) */
export function toggleIdenticalGroup(lines: readonly IdenticalLine[], toggled: ReadonlySet<string>): Set<string> {
  const turnOn = !lines.every((line) => isIdenticalLineOn(line, toggled));
  const next = new Set(toggled);
  for (const line of lines) {
    // 켜려면 - 기본이 꺼진 줄만 뒤집힌 채여야 한다. 끄려면 그 반대
    if (startsOff(line) === turnOn) next.add(line.rowKey);
    else next.delete(line.rowKey);
  }
  return next;
}

export interface IdenticalCounts {
  total: number;
  on: number;
  oneToOne: number;
  oneToMany: number;
  manyToOne: number;
}

/** 판 머리의 수 - 줄 수, 켠 줄(지금 확정할 수 없는 줄은 켤 수 없다), 모양마다 */
export function countIdentical(lines: readonly IdenticalLine[], toggled: ReadonlySet<string>, isBlocked: (rowKey: string) => boolean = () => false): IdenticalCounts {
  const of = (shape: IdenticalShape) => lines.filter((line) => line.shape === shape).length;
  return { total: lines.length, on: lines.filter((line) => !isBlocked(line.rowKey) && isIdenticalLineOn(line, toggled)).length, oneToOne: of("one_to_one"), oneToMany: of("one_to_many"), manyToOne: of("many_to_one") };
}

export interface IdenticalDocGroup {
  /** New 문서(To-Be 문서 id) - 모르면 null */
  docId: number | null;
  lines: IdenticalLine[];
}

/** 문서마다 묶음(F6-R4) - 줄의 첫 New 문장이 든 New 문서로, 문서는 처음 나온 차례 */
export function groupIdenticalLines(lines: readonly IdenticalLine[], docOf: (targetId: number) => number | undefined): IdenticalDocGroup[] {
  const groups = new Map<number | null, IdenticalLine[]>();
  for (const line of lines) {
    const docId = docOf(line.targetIds[0] ?? -1) ?? null;
    groups.set(docId, [...(groups.get(docId) ?? []), line]);
  }
  return [...groups].map(([docId, items]) => ({ docId, lines: items }));
}

/** 그 줄 단위들의 같은 글 New - 단위마다 한 묶음(추천 카드 하나). 1:다는 카드 하나에 New 여럿이다(F6-R2) */
export function listIdenticalTargets(candidates: readonly IdenticalCandidate[], unitIds: readonly number[]): number[][] {
  return unitIds.flatMap((unitId) => {
    const targetIds = candidates.filter((item) => item.unit_id === unitId).map((item) => item.target_id);
    return targetIds.length > 0 ? [targetIds] : [];
  });
}

/**
 * 확정을 누른 때 이미 낡은 줄(Review Focus 2) - 판을 연 뒤 그 Old 줄(짝이면 두 쪽 모두 - 잇기는 짝째라 정해 둔 짝 상대의 이음까지 옮긴다)을 정했거나 New 문장에 출처가 생겼다.
 * 그 줄은 건너뛰고 수를 알린다(확정을 덮어쓰지 않는다)
 */
export function listStaleLines(lines: readonly IdenticalLine[], isRowOpen: (rowKey: string) => boolean, isTargetFree: (targetId: number) => boolean): IdenticalLine[] {
  return lines.filter((line) => !isRowOpen(line.rowKey) || !line.targetIds.every(isTargetFree));
}

/** 판이 그리는 한 줄 */
export interface IdenticalLineView {
  rowKey: string;
  /** Old 줄의 글 - 같은 글 후보인 첫 단위의 것(번호 · 글머리 그대로) */
  oldText: string;
  lang: UnitLang;
  /** 갈 New 자리 이름("WI-04 · 1. Preparation" · "WI-04 · Table 2 · C-3") - 1:다면 여럿 */
  places: string[];
  shape: IdenticalShape;
  hasCell: boolean;
  isLoose: boolean;
  isOn: boolean;
  /** 지금 확정할 수 없는 줄의 까닭(참조 번호 확인 등, 문구 열쇠) - 체크가 꺼진 채 잠긴다. 아니면 null */
  blockKey: string | null;
  /** 한/영 짝 줄이면 함께 이어지는 다른 언어("KO" · "EN"), 아니면 null */
  mate: string | null;
  /** 갈 New 자리마다의 미리보기(places와 같은 차례, 목록에 없는 자리는 뺀다) - 1:다면 그 글을 모두 보인다(앞머리만 다른 글이 섞였는지 눈으로 본다) */
  previews: Array<{ place: string; preview: PlacePreview }>;
}

export interface IdenticalGroupView {
  key: string;
  /** New 문서 번호 */
  label: string;
  lines: IdenticalLineView[];
}

/** 판의 줄을 그릴 때 읽는 것 - 화면이 이미 받은 Old 단위와 New 문장 목록 */
export interface IdenticalRead {
  unitOf: (unitId: number) => { text: string; lang: UnitLang } | undefined;
  /** 그 줄의 모든 단위 - 후보가 아닌 짝 상대를 찾는다 */
  rowUnitsOf: (rowKey: string) => readonly number[];
  /** New 문장(칸 포함)의 문서와 자리 이름(절 · 칸 자리, 없으면 빈 글) */
  placeOf: (targetId: number) => { docId: number; docCode: string; place: string } | undefined;
  previewOf: (targetId: number) => PlacePreview | null;
  /** 그 줄을 지금 확정할 수 없는 까닭(문구 열쇠) - 없으면 null */
  blockOf: (rowKey: string) => string | null;
}

const PAIR_LANGS: ReadonlySet<UnitLang> = new Set(["ko", "en"]);

/** 판에 그릴 것 - 문서마다 묶음, 줄마다 Old 글 · 갈 곳 · 켬 · 짝 상대 · 미리보기 */
export function buildIdenticalView(lines: readonly IdenticalLine[], toggled: ReadonlySet<string>, read: IdenticalRead): IdenticalGroupView[] {
  return groupIdenticalLines(lines, (targetId) => read.placeOf(targetId)?.docId).map((group) => ({
    key: group.docId === null ? "none" : String(group.docId),
    label: read.placeOf(group.lines[0]?.targetIds[0] ?? -1)?.docCode ?? "–",
    lines: group.lines.map((line) => {
      const unit = read.unitOf(line.unitIds[0] ?? -1);
      // 짝 상대 - 그 줄에서 후보가 아닌 다른 언어 단위. 잇기는 짝째라 함께 이어진다(F1)
      const mate = read.rowUnitsOf(line.rowKey).filter((id) => !line.unitIds.includes(id)).map((id) => read.unitOf(id)?.lang).find((lang) => lang !== undefined && PAIR_LANGS.has(lang));
      const places = line.targetIds.map((targetId) => {
        const at = read.placeOf(targetId);
        return at === undefined ? `#${targetId}` : at.place === "" ? at.docCode : `${at.docCode} · ${at.place}`;
      });
      return {
        rowKey: line.rowKey,
        oldText: unit?.text ?? "",
        lang: unit?.lang ?? "neutral",
        places,
        shape: line.shape,
        hasCell: line.hasCell,
        isLoose: line.isLoose,
        isOn: read.blockOf(line.rowKey) === null && isIdenticalLineOn(line, toggled),
        blockKey: read.blockOf(line.rowKey),
        mate: mate === undefined ? null : mate.toUpperCase(),
        previews: line.targetIds.flatMap((targetId, index) => {
          const preview = read.previewOf(targetId);
          return preview === null ? [] : [{ place: places[index] ?? "", preview }];
        }),
      };
    }),
  }));
}
