// Assign 화면에서 Old 조각을 New 문장으로 끄는 순수 모델 - 끌 수 있는 때, 표 한 장, 놓을 수 있는 곳, 놓았을 때 클릭과 같은 판단을 정한다.
// 설계: 2026-11-16-drag-and-drop §6 (docs/architecture/decisions.md)
import type { DragCard } from "./box-drag";
import type { ComposedSection, WiPart } from "./api-sop";
import type { Destination, DestinationOption, SentenceSlot } from "./classify-model";

export interface OldDragGate {
  canEdit: boolean;
  mode: "old" | "unsourced";
  isPairPicking: boolean;
  isSolo: boolean;
}

/** Old 조각을 끌 수 있나 - 꺼지면 조각에 data-drag-box도 달지 않아 글자가 지금처럼 긁힌다 */
export function canDragOld(gate: OldDragGate): boolean {
  return gate.canEdit && gate.mode === "old" && !gate.isPairPicking && !gate.isSolo;
}

export interface DragUnit {
  display_id: string;
  text: string;
}

/**
 * 표 한 장 - 줄 첫 Unit의 ID와 글, Unit이 둘 이상이면 countLabel(개수). 긴 문단이 한 줄로 남게 공백을 접는다.
 * 고른 줄 여럿을 함께 끌면(rows.count가 둘 이상) Unit 수 대신 줄 수다("3줄", F3-R7 - 짝 줄은 한 줄)
 */
export function buildOldDragCard(units: readonly DragUnit[], countLabel: (count: number) => string, rows?: { count: number; label: (count: number) => string }): DragCard {
  if (units.length === 0) return { id: "", text: "", count: null };
  return {
    id: units[0].display_id,
    text: units[0].text.replace(/\s+/g, " ").trim(),
    count: rows !== undefined && rows.count > 1 ? rows.label(rows.count) : units.length > 1 ? countLabel(units.length) : null,
  };
}

/**
 * 끌 줄(F3-R7) - 고른 줄 안을 눌러 끌면 고른 줄 모두(문서 순서), 밖을 누르면 그 줄 하나다. keepsPick - 고른 줄 밖을 끌었다:
 * 놓은 뒤에도 여럿 고름이 그대로 남는다(안을 끌었으면 그 줄들을 이은 것이라 고름을 푼다)
 */
export function pickDragRows(pressedKey: string, checked: ReadonlySet<string>, orderOf: (key: string) => number): { rowKeys: string[]; keepsPick: boolean } {
  if (!checked.has(pressedKey)) return { rowKeys: [pressedKey], keepsPick: true };
  return { rowKeys: [...checked].sort((a, b) => orderOf(a) - orderOf(b)), keepsPick: false };
}

/**
 * 끄는 동안 놓을 곳이 New 문장으로 좁아지나 - 고른 줄 여럿을 함께 끌 때만이다(모두 여기, F3-R7).
 * 한 줄 끌기는 지금처럼 모든 놓을 곳을 본다: 캡션 자리 · 옆 패널 나무 · 합치기 · 짝 맺기 · 템플릿 자리 · 보내기와 그 거절(N/A 칸 · 받지 않는 절 · 같은 칸 · 이미 쓴 문서)
 */
export function isLinkOnlyDrag(rowKeys: readonly string[]): boolean {
  return rowKeys.length > 1;
}

/** 이은 줄을 New 문장에 놓는 뜻(F3-R8) - 아직 이음이 없으면 잇기, 있으면 그냥 놓기 = 바꾸기 · 끄는 도중 Ctrl(⌘) = 더하기 */
export type LinkDropMode = "link" | "replace" | "add";

export function readLinkDropMode(hasLinks: boolean, isAdding: boolean): LinkDropMode {
  if (!hasLinks) return "link";
  return isAdding ? "add" : "replace";
}

/** 끌려가는 표 끝의 짧은 글("→ 잇기" · "→ 바꾸기" · "+ 더하기")과 화면 밖 상태 글의 문구 키 */
export const LINK_DROP_DEST_KEYS: Record<LinkDropMode, string> = { link: "assign.drag.dest.link", replace: "assign.drag.dest.replace", add: "assign.drag.dest.add" };
export const LINK_DROP_NOTE_KEYS: Record<LinkDropMode, string> = { link: "assign.drag.link", replace: "assign.drag.replace", add: "assign.drag.add" };

/**
 * 포인터 밑에서 읽은 것 - isReadOnly는 New 칸의 data-read-only(엮은 문서), isLinkable은 이을 수 있는 박스(data-linkable)나 이미 쓴 문서 표의 칸 상자(data-drop="cell", 시안 2 D5)인가
 */
export interface NewHit {
  targetId: number;
  isReadOnly: boolean;
  isLinkable: boolean;
  /** 이미 쓴 New 표의 머리 줄(칸 밖, data-drop="table") - 거기 놓으면 표째 잇기(F4-R8) */
  isTable?: boolean;
}

/** link = 문장 · 칸에 잇기, link_table = New 표에 표째 잇기(Old 표 한 줄만, F4) */
export type AssignDrop = { kind: "link"; targetId: number } | { kind: "link_table"; targetId: number } | { kind: "none" };

/** 놓이는 곳은 이미 쓴 문서의 이을 수 있는 문장 박스와 표 칸 - 칸에 놓기도 문장에 놓기와 같은 잇기다. 표 머리 줄은 표째, 끄는 것이 Old 표가 아니면 놓이지 않는다 */
export function findAssignDrop(hit: NewHit | null, isOldTable = false): AssignDrop {
  if (hit === null || hit.isReadOnly || !hit.isLinkable) return { kind: "none" };
  if (hit.isTable) return isOldTable ? { kind: "link_table", targetId: hit.targetId } : { kind: "none" };
  return { kind: "link", targetId: hit.targetId };
}

/** 엮은 문서의 한 줄 - groupKey는 첫 출처 Unit이 든 Old 줄(같으면 한 의미 묶음), 출처가 없으면 null */
export interface DropItem {
  targetId: number;
  groupKey: string | null;
  sourceUnitIds: readonly number[];
}

/** 엮은 문서의 한 칸 - key는 ComposedSection.location_key. isAssignable은 문장을 받는 절인가(묶음 · 앱이 채우는 목록은 아니다, 서버 422 slot_not_assignable) */
export interface DropSection {
  key: string;
  isNa: boolean;
  isAssignable: boolean;
  items: DropItem[];
}

export function buildDropSections(sections: readonly Pick<ComposedSection, "location_key" | "na_reason" | "kind" | "items">[], rowKeyOf: (unitId: number) => string | undefined): DropSection[] {
  return sections.map((section) => ({
    key: section.location_key,
    isNa: section.na_reason !== null,
    isAssignable: section.kind !== "group" && section.kind !== "auto_list",
    items: section.items.map((item) => ({
      targetId: item.target_id,
      groupKey: item.source_unit_ids.length > 0 ? (rowKeyOf(item.source_unit_ids[0]) ?? null) : null,
      sourceUnitIds: item.source_unit_ids,
    })),
  }));
}

export interface DropBlock {
  firstId: number;
  lastId: number;
}

/** hoverId가 든 의미 묶음 - groupKey(null 아님)가 같은 이웃 줄들. 그 칸에 없으면 null. 화면이 이 상자의 중간선을 잰다 */
export function findDropBlock(section: DropSection, hoverId: number): DropBlock | null {
  const at = section.items.findIndex((item) => item.targetId === hoverId);
  if (at < 0) return null;
  const key = section.items[at].groupKey;
  let first = at;
  let last = at;
  if (key !== null) {
    while (first > 0 && section.items[first - 1].groupKey === key) first -= 1;
    while (last < section.items.length - 1 && section.items[last + 1].groupKey === key) last += 1;
  }
  return { firstId: section.items[first].targetId, lastId: section.items[last].targetId };
}

export type SendRefusal = "na_slot" | "not_assignable" | "written_doc" | "same_slot";

/** 거절 문구 키 - na_slot·not_assignable·written_doc은 서버 거절과 같은 문구를 쓴다 */
export const REFUSAL_KEYS: Record<SendRefusal, string> = {
  na_slot: "rule.invalid_group.na_slot",
  not_assignable: "rule.slot_not_assignable",
  written_doc: "rule.invalid_group.match_doc_new_target",
  same_slot: "assign.drag.sameSlot",
};

export type SendDrop =
  | { kind: "gap"; sectionKey: string; after: number | null; edge: { targetId: number; side: "top" | "bottom" } }
  | { kind: "slot"; sectionKey: string }
  | { kind: "refused"; reason: SendRefusal }
  | { kind: "none" };

/** 엮은 문서의 줄 위 - isUpperHalf는 그 줄이 든 묶음 상자의 위 절반인가. dragUnitIds는 끄는 줄의 Unit */
export function resolveGapDrop(section: DropSection, hoverId: number, isUpperHalf: boolean, dragUnitIds: readonly number[]): SendDrop {
  const block = findDropBlock(section, hoverId);
  if (block === null) return { kind: "none" };
  if (section.isNa) return { kind: "refused", reason: "na_slot" };
  const drag = new Set(dragUnitIds);
  if (section.items.some((item) => item.sourceUnitIds.some((id) => drag.has(id)))) return { kind: "refused", reason: "same_slot" };
  if (!isUpperHalf) return { kind: "gap", sectionKey: section.key, after: block.lastId, edge: { targetId: block.lastId, side: "bottom" } };
  const before = section.items.findIndex((item) => item.targetId === block.firstId) - 1;
  return { kind: "gap", sectionKey: section.key, after: before >= 0 ? section.items[before].targetId : null, edge: { targetId: block.firstId, side: "top" } };
}

/** 엮은 문서의 줄 없는 절 - 빈 칸은 받고, N/A 칸과 문장을 받지 않는 절(묶음 · 앱이 채우는 목록)은 거절한다. N/A가 먼저다 */
export function resolveSlotDrop(section: Pick<DropSection, "key" | "isNa" | "isAssignable">): SendDrop {
  if (section.isNa) return { kind: "refused", reason: "na_slot" };
  if (!section.isAssignable) return { kind: "refused", reason: "not_assignable" };
  return { kind: "slot", sectionKey: section.key };
}

export type TreeDrop = { kind: "place"; destination: Destination } | { kind: "refused"; reason: "na_slot" } | { kind: "none" };

/** 옆 패널 나무의 줄 - 클릭이 받는 그대로(disabled = N/A). 칸·step만 */
export function resolveTreeDrop(option: Pick<DestinationOption, "destination" | "disabled"> | undefined): TreeDrop {
  if (!option || (option.destination.kind !== "slot" && option.destination.kind !== "step")) return { kind: "none" };
  return option.disabled ? { kind: "refused", reason: "na_slot" } : { kind: "place", destination: option.destination };
}

function isWiPart(value: string): value is WiPart {
  return value === "instruction" || value === "why";
}

/** 엮은 문서의 칸 키(서버 _plan_sections의 키)가 가리키는 보낼 곳 - 모르는 모양(path:)은 null */
export function readSectionDestination(docId: number, sectionKey: string): Destination | null {
  if (!sectionKey.includes(":")) return { kind: "slot", docId, slotKey: sectionKey };
  const [head, ...rest] = sectionKey.split(":");
  if (head === "unstepped" && rest.length === 1 && isWiPart(rest[0])) return { kind: "step", docId, step: null, part: rest[0] };
  if (head === "step" && rest.length === 2 && /^\d+$/.test(rest[0]) && isWiPart(rest[1])) return { kind: "step", docId, step: Number(rest[0]), part: rest[1] };
  return null;
}

/** 보낼 곳이 가리키는 엮은 문서의 칸 키 - 칸·step이 아니면 null */
export function getSectionKey(destination: Destination | null): string | null {
  if (destination?.kind === "slot") return destination.slotKey;
  if (destination?.kind === "step") return destination.step === null ? `unstepped:${destination.part}` : `step:${destination.step}:${destination.part}`;
  return null;
}

/** 초안의 자리가 아직 그 칸에 있나 - 맨 앞(after null)은 칸이 있으면 참 */
export function isPositionLive(sections: readonly DropSection[], sectionKey: string, after: number | null): boolean {
  const section = sections.find((candidate) => candidate.key === sectionKey);
  if (!section) return false;
  return after === null || section.items.some((item) => item.targetId === after);
}

export interface DraftLine {
  key: string;
  lang: SentenceSlot["lang"];
  text: string;
}

/** 점선 초안의 줄 - 서버가 끼울 순서(영어 먼저, 번역 칸은 같은 출처 칸 바로 뒤). texts는 사람이 고친 글(칸 key별) */
export function listDraftLines(slots: readonly Pick<SentenceSlot, "key" | "lang" | "text" | "sourceIds" | "isTranslated">[], texts: Readonly<Record<string, string>>): DraftLine[] {
  const own = slots.filter((slot) => !slot.isTranslated);
  const ordered = [...own.filter((slot) => slot.lang === "en"), ...own.filter((slot) => slot.lang !== "en")];
  for (const slot of slots.filter((candidate) => candidate.isTranslated)) {
    if (!(texts[slot.key] ?? slot.text).trim()) continue;
    // 출처 없는 번역 칸은 출처 없는 다른 줄 뒤가 아니라 끝으로 간다
    const at = slot.sourceIds.length === 0 ? -1 : ordered.map((line) => line.sourceIds[0]).lastIndexOf(slot.sourceIds[0]);
    ordered.splice(at < 0 ? ordered.length : at + 1, 0, slot);
  }
  return ordered.map((slot) => ({ key: slot.key, lang: slot.lang, text: texts[slot.key] ?? slot.text }));
}
