// 사람이 숨긴 New 구역(F9)의 화면 모델 - 문서 보기의 hidden_sections(제목과 그 아래 단위)를 저절로 숨긴 줄(잡음 표시)과 같은 흐린 블록 한 줄
// "HIDDEN · 제목 · n문장"으로 접게 표시한다(설계 D4 - 자동 · 손 같은 모양). 범위는 서버가 정해 보낸다 - 화면은 그 규칙의 사본을 두지 않는다.

import { ApiError } from "./api";
import type { DocumentView, HiddenSection, ViewUnit } from "./api-sop";

/** 블록 머리에 적는 것 - 제목 글과 서버가 센 문장 수 */
export interface HiddenSectionLabel {
  id: number;
  title: string;
  sentenceCount: number;
}

/** 그려지는 구역만 - 다른 숨긴 구역 안에 든 구역은 바깥 것이 덮는다(문서 순서로 앞선 제목이 먼저 잡는다) */
function listShownSections(view: DocumentView): { section: HiddenSection; unitIds: number[] }[] {
  const sections = view.hidden_sections ?? [];
  if (sections.length === 0) return [];
  const order = new Map(view.units.map((unit, index) => [unit.id, index]));
  const taken = new Set<number>();
  const shown: { section: HiddenSection; unitIds: number[] }[] = [];
  for (const section of [...sections].sort((a, b) => (order.get(a.heading_unit_id) ?? 0) - (order.get(b.heading_unit_id) ?? 0))) {
    if (taken.has(section.heading_unit_id) || !order.has(section.heading_unit_id)) continue;
    const unitIds = [section.heading_unit_id, ...section.unit_ids];
    for (const id of unitIds) taken.add(id);
    shown.push({ section, unitIds });
  }
  return shown;
}

/**
 * 숨긴 구역의 단위(제목과 그 아래)에 블록 표시(noise_kind "hidden" · hidden_section_id)를 단 보기 - 용지 · 메뉴 · 짝 · 나누기가 저절로 숨긴 줄처럼 다룬다
 * (접어 그리고, 고치거나 잇지 않는다). 화면에서만 다는 표시다(서버는 "hidden"을 보내지 않는다). 숨긴 것이 없으면 받은 보기 그대로
 */
export function markHiddenSections(view: DocumentView): DocumentView {
  const shown = listShownSections(view);
  if (shown.length === 0) return view;
  const sectionOf = new Map(shown.flatMap(({ section, unitIds }) => unitIds.map((id) => [id, section.id] as const)));
  return {
    ...view,
    units: view.units.map((unit) => {
      const sectionId = sectionOf.get(unit.id);
      return sectionId === undefined ? unit : { ...unit, noise_kind: "hidden", noise_reason: "", hidden_section_id: sectionId };
    }),
  };
}

/** 그려지는 구역 id → 머리 글. 제목은 문단 번호까지 원문 그대로(줄은 CSS가 말줄임한다) */
export function listHiddenLabels(view: DocumentView): Map<number, HiddenSectionLabel> {
  const texts = new Map(view.units.map((unit) => [unit.id, unit.text]));
  return new Map(listShownSections(view).map(({ section }) => [section.id, { id: section.id, title: (texts.get(section.heading_unit_id) ?? "").replace(/\s+/g, " ").trim(), sentenceCount: section.sentence_count }]));
}

/** 우클릭 "이 구역 숨기기"를 둘 제목인가 - New 문서 본문의 묶이지 않은 제목(저절로 숨긴 줄 · 이미 숨긴 구역의 제목은 블록이라 박스가 없다). 서버가 같은 것을 다시 본다 */
export function canHideSection(unit: Pick<ViewUnit, "kind" | "noise_kind" | "group_unit_id">, part: string | undefined, side: string): boolean {
  return side === "new" && part === "body" && unit.kind === "heading" && !unit.noise_kind && unit.group_unit_id === null;
}

/** 서버가 먼저 묻는 숨기기(409 hidden_section_has_links)면 그 구역의 이음 수 - 아니면 null */
export function readHiddenLinkCount(err: unknown): number | null {
  const rule = err instanceof ApiError ? err.rule : null;
  return rule?.code === "hidden_section_has_links" && typeof rule.link_count === "number" ? rule.link_count : null;
}
