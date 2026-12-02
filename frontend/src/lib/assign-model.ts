// Assign 화면 모델 - Old 조각 한 줄씩 보낼 곳을 정한다(설계 2026-11-09-assign-unified, docs/architecture/decisions.md).
// 저장 요청은 classify-model의 buildGroupSave(보낼 곳 link 포함)가 만들고, 여기는 묶음 합치기·함께 확정·짝 자동·추천 섞기·범위 규칙이다.

import { getDestinationId, type Destination, type DestinationOption } from "./classify-model";
import type { CellPlace, Group, NewCandidate, TableLabel, UnitLang, WrittenSentence } from "./api-sop";
import { formatCellPlace } from "./unwrap-model";
import { isTextTarget } from "./target-kind";

/** 연결 저장 전에 줄 묶음과 고른 문장들의 묶음을 하나로 - 서버는 닫힌 묶음 전체를 받아야 저장한다 */
export function mergeGroups(groups: Group[]): Group {
  const units = new Map<number, Group["units"][number]>();
  const targets = new Map<number, Group["targets"][number]>();
  for (const group of groups) {
    for (const unit of group.units) if (!units.has(unit.unit_id)) units.set(unit.unit_id, unit);
    for (const target of group.targets) if (!targets.has(target.id)) targets.set(target.id, target);
  }
  return { units: [...units.values()], targets: [...targets.values()] };
}

export interface CoConfirmed {
  /** table = 표 새 문장(글이 없다) - 화면이 표 이름과 cells(함께 확정되는 나머지 칸 수)로 적는다 */
  kind: "unit" | "target" | "table";
  id: number;
  label: string;
  cells?: number;
}

/**
 * 확정 한 번이 함께 확정하는 것 - 줄 밖 단위와 고르지 않은 문장 중 아직 확정되지 않은 것(사람이 보고 누르게 보여 준다).
 * 표 칸 하나를 이으면 표와 칸이 한 묶음이라 그 표와 나머지 칸이 함께 확정된다(F5) - 표는 한 줄로, 칸은 그 줄의 수로 센다.
 */
export function listCoConfirmed(group: Group, rowUnitIds: number[], picked: number[]): CoConfirmed[] {
  const units = group.units
    .filter((unit) => !rowUnitIds.includes(unit.unit_id) && unit.decision.status !== "confirmed")
    .map((unit): CoConfirmed => ({ kind: "unit", id: unit.unit_id, label: unit.display_id }));
  const isOpen = (target: Group["targets"][number]) => !picked.includes(target.id) && target.status !== "confirmed";
  const targets = group.targets
    .filter((target) => target.parent_target_id === null && isOpen(target))
    .map((target): CoConfirmed => {
      if (target.kind !== "table") return { kind: "target", id: target.id, label: target.confirmed_text || target.ai_text };
      const cells = group.targets.filter((cell) => cell.parent_target_id === target.id && cell.cell_row !== null && isOpen(cell)).length;
      return { kind: "table", id: target.id, label: "", cells };
    });
  return [...units, ...targets];
}

/** New 표 줄의 표 이름 - 칸이 실어 온 자리 재료의 이름(서버가 문서 보기와 같게 센다). 칸이 없거나 재료가 없으면 null */
export function readTableLabel(row: Pick<WrittenSentence, "table"> | undefined): TableLabel | null {
  return row?.table?.cells.find((cell) => cell.place)?.place?.label ?? null;
}

/** 고른 New 하나를 고른 곳 상자의 줄로 - 문장 줄은 그대로, 칸 새 문장은 그 칸이 든 표 줄의 문서와 칸의 글 · 언어 · 출처(F5). 모르면 null */
export function readPickedRow(
  targetId: number,
  written: ReadonlyMap<number, WrittenSentence>,
  cellOwners: ReadonlyMap<number, WrittenSentence>,
): WrittenSentence | null {
  const row = written.get(targetId);
  if (row) return row;
  const owner = cellOwners.get(targetId);
  const cell = owner?.table?.cells.find((item) => item.target_id === targetId);
  if (!owner || !cell) return null;
  return {
    ...owner, target_id: cell.target_id, kind: "sentence", lang: cell.lang, text: cell.text, status: cell.status,
    change_type: cell.change_type ?? null, source_unit_ids: cell.source_unit_ids, revision: cell.revision ?? owner.revision,
    new_unit_id: cell.new_unit_id ?? null, partner_target_id: null, ref: null, ref_issue: null, table: null, figure: null, caption: null, caption_target_ids: [],
  };
}

/** 한 언어 문장을 고르면 그 New 짝 문장도 늘 함께 - 줄에 그 언어 Old 조각이 없으면 줄의 조각이 출처가 되어 번역이 된다(제품 명세 §7.7) */
export function addPartnerTargets(picked: number[], written: Map<number, WrittenSentence>): number[] {
  const result = [...picked];
  for (const id of picked) {
    const partner = written.get(written.get(id)?.partner_target_id ?? -1);
    if (partner && !result.includes(partner.target_id)) result.push(partner.target_id);
  }
  return result;
}

export interface Recommendation {
  key: string;
  destination: Destination;
  why: string;
  /** ai = AI 제안, identical = 같은 글(번호 · 글머리 · 공백 모양만 다른 문장 포함), similar = 비슷한 문장(유사도는 확률로 보이지 않는다) */
  source: "ai" | "identical" | "similar";
}

export interface RecommendInput {
  aiLinks: Array<{ targetIds: number[]; why: string }>;
  aiPlaces: Array<{ destination: Destination; why: string }>;
  /** 같은 글 New - 묶음 하나가 카드 하나다(1:다는 New 여럿, match-model.listIdenticalTargets) */
  identical: number[][];
  similar: NewCandidate[];
  /** 칸 제목으로 갈 줄(띠 표 제목 줄, F12 G5) - AI가 고른 SOP 칸은 그 칸의 칸 제목 자리를 바로 앞에 함께 권한다 */
  headingPlaces?: boolean;
}

const MAX_RECOMMENDATIONS = 5;

function keyOf(destination: Destination): string {
  if (destination.kind === "link") return `link:${[...destination.targetIds].sort((a, b) => a - b).join(",")}`;
  if (destination.kind === "slot") return `slot:${destination.docId}:${destination.slotKey}`;
  if (destination.kind === "slot_heading") return `heading:${destination.docId}:${destination.slotKey}`;
  if (destination.kind === "step") return `step:${destination.docId}:${destination.step ?? "none"}:${destination.part}`;
  return destination.kind;
}

/**
 * ① 추천 - 같은 글 → AI 연결 → AI 칸·삭제 → 비슷한 문장(F6-R3: 글이 같은 곳이 맨 위), 같은 곳은 한 번만, 최대 5. 칸 제목으로 갈 줄은 AI 칸 앞에 그 칸 제목 자리.
 * expandLink는 고를 때 더해질 문장(New 짝, addPartnerTargets)을 미리 더한다 - 짝의 두 문장이 카드 둘로 갈리지 않게.
 */
export function buildRecommendations(input: RecommendInput, expandLink: (targetIds: number[]) => number[] = (ids) => ids): Recommendation[] {
  const link = (targetIds: number[]): Destination => ({ kind: "link", targetIds: expandLink(targetIds) });
  const all: Recommendation[] = [
    ...input.identical.map((targetIds): Omit<Recommendation, "key"> => ({ destination: link(targetIds), why: "", source: "identical" })),
    ...input.aiLinks.map((item): Omit<Recommendation, "key"> => ({ destination: link(item.targetIds), why: item.why, source: "ai" })),
    ...input.aiPlaces.flatMap((item): Array<Omit<Recommendation, "key">> => [
      ...(input.headingPlaces && item.destination.kind === "slot"
        ? [{ destination: { kind: "slot_heading", docId: item.destination.docId, slotKey: item.destination.slotKey } as const, why: item.why, source: "ai" as const }]
        : []),
      { destination: item.destination, why: item.why, source: "ai" },
    ]),
    ...input.similar.map((item): Omit<Recommendation, "key"> => ({ destination: link([item.target_id]), why: "", source: "similar" })),
  ].map((rec) => ({ ...rec, key: keyOf(rec.destination) }));
  const seen = new Set<string>();
  return all.filter((rec) => !seen.has(rec.key) && seen.add(rec.key)).slice(0, MAX_RECOMMENDATIONS);
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** 후보(동일 · 비슷)가 실어 온 칸 자리 이름 - 새 문장 id → "Table 2 · C-3"(F5-R2). 문장 후보는 넣지 않는다 */
export function buildCellPlaces(candidates: ReadonlyArray<{ target_id: number; place?: CellPlace | null }>, t: Translate): Map<number, string> {
  return new Map(candidates.flatMap((item) => (item.place ? [[item.target_id, formatCellPlace(item.place, t)] as const] : [])));
}

/** 추천 카드 · 확정 단추가 적을 New 하나 - place는 칸 자리 이름(모르면 null) */
export interface LinkCardTarget {
  docCode: string;
  section: string;
  text: string;
  place: string | null;
}

/** 이을 New 하나를 카드 글로 - 문장 줄은 그 줄, 칸 새 문장은 그 칸이 든 표 줄의 문서 · 절과 칸의 글(F5 - 칸은 목록에 줄이 없다). 모르면 null */
export function readLinkCardTarget(
  targetId: number,
  written: ReadonlyMap<number, WrittenSentence>,
  cellOwners: ReadonlyMap<number, WrittenSentence>,
  places: ReadonlyMap<number, string>,
): LinkCardTarget | null {
  const row = written.get(targetId);
  if (row) return { docCode: row.doc_code, section: row.section_path, text: row.text, place: places.get(targetId) ?? null };
  const owner = cellOwners.get(targetId);
  const cell = owner?.table?.cells.find((item) => item.target_id === targetId);
  if (!owner || !cell) return null;
  return { docCode: owner.doc_code, section: owner.section_path, text: cell.text, place: places.get(targetId) ?? null };
}

/** 아직 쓰지 않은 문서(숨긴 기능)로 보내라는 추천을 뺀다 - 잇기 · 삭제만 남는다. 칸 추천에 앞세운 칸 제목 자리도 함께 빠진다 */
export function dropHiddenRecommendations(recommendations: Recommendation[], drafting: boolean): Recommendation[] {
  if (drafting) return recommendations;
  return recommendations.filter((rec) => rec.destination.kind === "link" || rec.destination.kind === "delete");
}

/**
 * 추천 카드가 지금 고른 곳인가 - 문장 추천은 고를 때 New 짝 문장이 더해지므로(addPartnerTargets) 짝까지 넣은 묶음과 견준다.
 * 추천의 ID만 견주면 New 짝이 있는 문장에서 고른 표시가 영영 켜지지 않는다.
 */
export function isRecommendationPicked(draft: Destination | null, rec: Destination, written: Map<number, WrittenSentence>): boolean {
  if (draft === null) return false;
  if (rec.kind !== "link" || draft.kind !== "link") return getDestinationId(draft) === getDestinationId(rec);
  const expected = new Set(addPartnerTargets(rec.targetIds, written));
  return draft.targetIds.length === expected.size && draft.targetIds.every((id) => expected.has(id));
}

/** Old 조각 하나와 New 문장 하나의 이음 - draft는 고르기만 하고 아직 저장하지 않은 것 */
export interface LinkPair {
  unitId: number;
  targetId: number;
  draft: boolean;
  /** AI가 이어 두고 아직 확정하지 않은 이음 - 선을 AI 색(보라)으로 그린다 */
  ai: boolean;
}

/** 선이 끝날 수 있는 새 문장 - 문장 줄과 표의 칸 문장(표 줄 자체는 표째 이은 때만 출처가 있다) */
export type LinkableRow = Pick<WrittenSentence, "target_id" | "source_unit_ids" | "status" | "lang">;

/** New 문장 목록을 선이 끝날 곳으로 편다 - 칸에 이은 선은 표가 아니라 그 칸에서 끝난다(쪼개기 먼저 §8 4-3) */
export function listLinkableRows(rows: readonly WrittenSentence[]): LinkableRow[] {
  return rows.flatMap((row) => [row, ...(row.table?.cells ?? [])]);
}

/**
 * 두 문서 사이에 그릴 이음 - 지금 열린 New 문서의 문장 출처 중 지금 열린 Old 문서의 조각만, 그리고 고른 줄의 아직 저장 안 한 고름.
 * 고름은 같은 언어 Old 조각과 잇고, 줄에 그 언어 조각이 없으면 줄의 조각 모두와 잇는다(저장도 그 조각들이 출처인 번역이다, 제품 명세 §7.7).
 */
export function buildLinkPairs(
  newRows: readonly LinkableRow[],
  oldUnitIds: ReadonlySet<number>,
  draft: { units: Array<{ id: number; lang: UnitLang }>; targetIds: number[] } | null,
): LinkPair[] {
  const pairs: LinkPair[] = [];
  const seen = new Set<string>();
  for (const row of newRows) {
    for (const unitId of row.source_unit_ids) {
      if (!oldUnitIds.has(unitId)) continue;
      seen.add(`${unitId}:${row.target_id}`);
      pairs.push({ unitId, targetId: row.target_id, draft: false, ai: row.status === "ai_suggested" });
    }
  }
  if (!draft) return pairs;
  const langOf = new Map(newRows.map((row) => [row.target_id, row.lang]));
  for (const targetId of draft.targetIds) {
    const lang = langOf.get(targetId);
    if (lang === undefined) continue;
    const same = draft.units.filter((unit) => unit.lang === lang);
    for (const unit of same.length > 0 ? same : draft.units) {
      if (!oldUnitIds.has(unit.id) || seen.has(`${unit.id}:${targetId}`)) continue;
      pairs.push({ unitId: unit.id, targetId, draft: true, ai: false });
    }
  }
  return pairs;
}

/** 마우스를 올린 쪽의 맞은편 - Old 조각이면 이어진 New 문장들, New 문장이면 출처 Old 조각들 */
export function findLinkPartners(pairs: LinkPair[], side: "old" | "new", id: number): number[] {
  const result = pairs.filter((pair) => (side === "old" ? pair.unitId : pair.targetId) === id).map((pair) => (side === "old" ? pair.targetId : pair.unitId));
  return [...new Set(result)];
}

/** 화면에 보이는 이음이 이보다 많으면 고르거나 마우스를 올린 것만 그린다 - 선이 화면을 덮는다. 두 문서의 이음 전체가 아니라 두 끝이 다 보이는 것만 센다 */
export const MAX_LINES_ALL = 40;

/** 그릴 선 - 고른 줄·고른 문장·마우스를 올린 것에 닿는 선은 진하게, 많을 때는 그것만. pairs는 두 끝이 화면에 보이는 이음이다 */
export function pickDrawnLinks<T extends LinkPair>(pairs: T[], focusUnits: ReadonlySet<number>, focusTargets: ReadonlySet<number>, max = MAX_LINES_ALL): Array<T & { strong: boolean }> {
  const marked = pairs.map((pair) => ({ ...pair, strong: pair.draft || focusUnits.has(pair.unitId) || focusTargets.has(pair.targetId) }));
  return marked.length > max ? marked.filter((pair) => pair.strong) : marked;
}

/**
 * Confirm을 막는 까닭(메시지 키) - 결정 칸의 Confirm 단추·↵·그 자리 메뉴(끌어 놓은 초안 포함)가 같은 순서로 쓴다.
 * 이미 다른 Bundle로 이동한 줄(없앤 기능)은 읽기 전용이고(배정 취소만), 숨긴 새 문서의 자리는 확정하지 않고(배정 취소나 잇기만), 참조 번호 확인이 먼저, 그다음 캡션 없는 표·그림(서버 caption_required 전에 멈춘다). 막지 않으면 null.
 */
export function readConfirmBlockKey(gates: { isRefGate: boolean; isCaptionGate: boolean; isHiddenPlace?: boolean; isLegacyMove?: boolean }): "assign.legacyMove.confirm" | "assign.hidden.confirm" | "assign.ref.checkFirst" | "assign.caption.needed" | null {
  if (gates.isLegacyMove) return "assign.legacyMove.confirm";
  if (gates.isHiddenPlace) return "assign.hidden.confirm";
  if (gates.isRefGate) return "assign.ref.checkFirst";
  return gates.isCaptionGate ? "assign.caption.needed" : null;
}

/** 끊은 뒤 남는 고름 - 끊는 문장과 그 한/영 짝 문장을 함께 뺀다(짝 한쪽만 남기면 다음 고름이 짝을 다시 붙인다) */
export function listUnlinkRemainder(targetIds: number[], targetId: number, written: Map<number, WrittenSentence>): number[] {
  const partner = written.get(targetId)?.partner_target_id ?? null;
  return targetIds.filter((id) => id !== targetId && id !== partner);
}

/** 출처가 없고 신규로도 표시하지 않은 New 문장(새로 올린 문서는 제목도, F8) - 검토 요청을 막는다. 표·그림은 이번 화면에서 잇지 않는다(설계 §2) */
export function listUnsourced(rows: WrittenSentence[]): WrittenSentence[] {
  return rows.filter((row) => isTextTarget(row.kind) && row.source_unit_ids.length === 0 && row.change_type !== "new");
}

const ZOOM_MIN = 0.7;
const ZOOM_MAX = 1.6;
const SPLIT_MIN = 0.3;
const SPLIT_MAX = 0.7;

/** 문서별 확대 - 70~160%, 10% 단위 */
export function clampZoom(zoom: number): number {
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) * 10) / 10;
}

export function stepZoom(zoom: number, dir: "+" | "-" | "0"): number {
  if (dir === "0") return 1;
  return clampZoom(zoom + (dir === "+" ? 0.1 : -0.1));
}

// 세로선을 이 비율 너머(오른쪽 끝 가까이)에서 놓으면 New 칸을 접어 한 단 보기가 된다 - 폭 상한(70%)과 멀어 폭 고르기와 헷갈리지 않는다
const SINGLE_DROP_AT = 0.9;

/** 세로선을 놓은 자리(왼쪽 비율, 자르지 않은 값)가 한 단 보기로 접는 자리인가 */
export function isSingleDrop(rawRatio: number): boolean {
  return rawRatio >= SINGLE_DROP_AT;
}

/** 두 문서 폭 - 왼쪽(Old) 비율 30~70% */
export function clampSplit(ratio: number): number {
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, ratio));
}

/** ② 가까운 곳 - 고른 문장 앞뒤의 문장(같은 New 문서, 표·그림 제외) */
export function pickNearby(rows: WrittenSentence[], targetIds: number[], span = 1): WrittenSentence[] {
  const anchor = rows.find((row) => targetIds.includes(row.target_id));
  if (!anchor) return [];
  const doc = rows.filter((row) => row.target_doc_id === anchor.target_doc_id && isTextTarget(row.kind));
  const positions = doc.map((row, index) => (targetIds.includes(row.target_id) ? index : -1)).filter((index) => index >= 0);
  const from = Math.min(...positions) - span;
  const to = Math.max(...positions) + span;
  return doc.filter((row, index) => index >= from && index <= to && !targetIds.includes(row.target_id));
}

/** ② 가까운 곳 - 같은 To-Be 문서의 다른 칸·단계(N/A도 보이되 고를 수 없다) */
export function listSiblingPlaces(options: DestinationOption[], destination: Destination, limit = 4): DestinationOption[] {
  if (destination.kind !== "slot" && destination.kind !== "step") return [];
  const own = keyOf(destination);
  return options.filter((option) => (option.destination.kind === "slot" || option.destination.kind === "step") && option.destination.docId === destination.docId && keyOf(option.destination) !== own).slice(0, limit);
}

/** "영어 만들기"·"한국어 만들기" - 한 언어만 있는 줄을 아직 안 쓴 문서의 칸에 확정한 뒤, 없는 언어 */
export function canMakeOtherLanguage(rowLangs: UnitLang[], destination: Destination | null, confirmed: boolean): "ko" | "en" | null {
  if (!confirmed || !destination || (destination.kind !== "slot" && destination.kind !== "step")) return null;
  const langs = new Set(rowLangs.filter((lang) => lang !== "neutral"));
  // 참조 줄(REF)은 한 줄뿐인 글이라 다른 언어 문장을 만들지 않는다
  if (langs.size !== 1 || langs.has("ref")) return null;
  return langs.has("ko") ? "en" : "ko";
}
