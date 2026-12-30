// 결과 표의 To-be Step No. 줄여 쓰기의 순수 셈(사용자 결정 2026-12-29 · 2026-12-30) - 필 목록, 미리 보기 글, 규칙 하나가 무엇을 바꾸는지, 저장할 op.
// 고를 수 있는 글과 규칙마다의 단계는 서버가 정한다(StepPlace.levels · rules) - 여기는 그 가운데서 고르고 세기만 한다. 화면은 components/export/use-step-levels.tsx.
import type { MappingOp } from "./api-assign";
import { STEP_RULES, type PreviewSheet, type StepPlace, type StepRule, type TargetStep } from "./api-export";

/** 표의 필 하나 - id는 그 표 안의 자리(행 · 묶음 · 차례) */
export interface StepPill {
  id: string;
  step: TargetStep;
}

const OP_CARDS_MAX = 2000; // 서버가 op 하나에 받는 카드 수(backend mappings.StepLevelOp)

/** 카드마다 설 단계 */
export type LevelMap = ReadonlyMap<number, number>;

export function getPillId(row: number, group: number, step: number): string {
  return `${row}:${group}:${step}`;
}

/** 표의 필 전부 - 위에서 아래로, 한 칸 안에서는 왼쪽부터 */
export function listStepPills(sheet: PreviewSheet): StepPill[] {
  return sheet.rows.flatMap((row, at) => (row.meta?.groups ?? []).flatMap((group, groupAt) => group.steps.flatMap((step, stepAt) => (step.text === "" ? [] : [{ id: getPillId(at, groupAt, stepAt), step }]))));
}

/** 단계를 고를 수 있는 곳 - 문서째 보낸 곳(카드 없음)과 윗 단계가 없는 번호는 아니다 */
export function isPickable(place: StepPlace): boolean {
  return place.card_id !== null && place.levels.length > 1;
}

export function canPickStep(step: TargetStep): boolean {
  return step.places.some(isPickable);
}

/** 고르지 못하는 까닭 - 문서째 보냈거나 윗 단계가 없다 */
export function readFixedReason(step: TargetStep): "document" | "top" {
  return step.places.some((place) => place.card_id === null && place.levels.length > 1) ? "document" : "top";
}

function readLevel(place: StepPlace, map: LevelMap): number {
  return Math.min(place.card_id === null ? place.level : (map.get(place.card_id) ?? place.level), place.levels.length - 1);
}

/** 그 단계로 바꾸면 필에 설 글 - 한 필의 곳들이 갈라지면 " / "로 잇는다(저장하면 필이 둘로 선다) */
export function readPillText(step: TargetStep, map: LevelMap): string {
  if (step.places.length === 0) return step.text;
  return [...new Set(step.places.map((place) => place.levels[readLevel(place, map)]))].join(" / ");
}

/** 고른 필들을 한 단계로(같은 선택지를 가진 필 하나) */
export function buildLevelMap(places: readonly StepPlace[], level: number): LevelMap {
  return new Map(places.flatMap((place) => (place.card_id === null ? [] : [[place.card_id, level]])));
}

/** 고른 필들을 규칙 하나로 */
export function buildRuleMap(steps: readonly TargetStep[], rule: StepRule): LevelMap {
  const at = STEP_RULES.indexOf(rule);
  return new Map(steps.flatMap((step) => step.places).flatMap((place) => (place.card_id === null ? [] : [[place.card_id, place.rules[at]]])));
}

export interface RuleEffect {
  changes: number;
  stays: number;
  /** 바뀌는 첫 필의 앞뒤 - 바뀌는 것이 없으면 null */
  sample: { from: string; to: string } | null;
  /** 그대로인 필의 글(같은 글은 한 번) */
  stayTexts: string[];
}

/** 규칙 하나가 고른 필들에 하는 일 - 바뀌는 몫과 그대로인 몫 */
export function readRuleEffect(steps: readonly TargetStep[], map: LevelMap): RuleEffect {
  const after = steps.map((step) => ({ step, text: readPillText(step, map) }));
  const changed = after.filter(({ step, text }) => text !== step.text);
  const [first] = changed;
  return {
    changes: changed.length,
    stays: after.length - changed.length,
    sample: first === undefined ? null : { from: first.step.text, to: first.text },
    stayTexts: [...new Set(after.filter(({ step, text }) => text === step.text).map(({ text }) => text))],
  };
}

/** 저장할 op - 단계마다 하나, 이미 그 단계인 카드는 뺀다. 바뀔 것이 없으면 빈 목록 */
export function buildLevelOps(steps: readonly TargetStep[], map: LevelMap): MappingOp[] {
  const byLevel = new Map<number, Set<number>>();
  for (const place of steps.flatMap((step) => step.places)) {
    const level = place.card_id === null ? undefined : map.get(place.card_id);
    if (place.card_id === null || level === undefined || level === place.level) continue;
    byLevel.set(level, (byLevel.get(level) ?? new Set()).add(place.card_id));
  }
  return [...byLevel].flatMap(([level, found]) => {
    const ids = [...found];
    return Array.from({ length: Math.ceil(ids.length / OP_CARDS_MAX) }, (_, at): MappingOp => ({ op: "step_level", mapping_ids: ids.slice(at * OP_CARDS_MAX, (at + 1) * OP_CARDS_MAX), level }));
  });
}

/** 방금 고른 단계를 겹친 표 - 저장과 다시 받기를 기다리지 않는다. 한 묶음 안에서 글이 같아진 필은 하나로(문서끼리 다시 묶는 것은 서버) */
export function applyLevels(sheet: PreviewSheet, map: LevelMap): PreviewSheet {
  if (map.size === 0) return sheet;
  const isTouched = (step: TargetStep) => step.places.some((place) => place.card_id !== null && map.has(place.card_id) && map.get(place.card_id) !== place.level);
  const rows = sheet.rows.map((row) => {
    if (row.meta?.groups?.some((group) => group.steps.some(isTouched)) !== true) return row;
    const groups = row.meta.groups.map((group) => {
      const steps = new Map<string, TargetStep>();
      for (const step of group.steps) {
        const places = step.places.map((place) => ({ ...place, level: readLevel(place, map) }));
        for (const text of places.length === 0 ? [step.text] : new Set(places.map((place) => place.levels[place.level]))) {
          const found = steps.get(text) ?? { text, paragraph_ids: [], places: [] };
          steps.set(text, {
            text,
            paragraph_ids: [...new Set([...found.paragraph_ids, ...step.paragraph_ids])],
            places: [...found.places, ...places.filter((place) => place.levels[place.level] === text)],
          });
        }
      }
      return { ...group, steps: [...steps.values()] };
    });
    return { ...row, meta: { ...row.meta, groups } };
  });
  return { ...sheet, rows };
}

/** 두 필 사이(양 끝까지) - 끌어 고르기 · Shift+누르기 */
export function listPillsBetween(ids: readonly string[], from: string, to: string): string[] {
  const [a, b] = [ids.indexOf(from), ids.indexOf(to)];
  return a < 0 || b < 0 ? [] : ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** 표에서 필이 있는 줄 - 위아래 자리와 그 필들(왼쪽부터) */
export interface PillRow {
  ids: readonly string[];
  top: number;
  bottom: number;
}

/** 끄는 영역의 한 끝 - 필 위면 그 필 */
export interface AreaEnd {
  y: number;
  pill: string | null;
}

/** 영역이 위아래로 닿은 줄의 필 전부. 끝이 필 위면 그 줄은 그 필까지만 - 한 줄 안에서는 두 끝이 다 필일 때만 자른다 */
export function listPillsInArea(rows: readonly PillRow[], from: AreaEnd, to: AreaEnd): string[] {
  const [upper, lower] = to.y >= from.y ? [from, to] : [to, from];
  const touched = rows.filter((row) => row.bottom > upper.y && row.top <= lower.y);
  const ids = touched.flatMap((row) => row.ids);
  if (upper.pill !== null && lower.pill !== null) return listPillsBetween(ids, upper.pill, lower.pill);
  if (touched.length < 2) return ids;
  const start = upper.pill === null ? 0 : Math.max(0, ids.indexOf(upper.pill));
  const end = lower.pill === null ? ids.length : ids.indexOf(lower.pill) + 1 || ids.length;
  return ids.slice(start, end);
}

/** 단계의 이름 - 전체 · 번호만 · 맨 위 · 지금에서 n단계 위. 지금보다 아래의 사이 단계는 부르는 말이 없다(null) */
export function readLevelName(place: StepPlace, level: number): { key: "full" | "number" | "top" | "up"; n: number } | null {
  if (level === 0) return { key: "full", n: 0 };
  if (level === place.rules[STEP_RULES.indexOf("number")]) return { key: "number", n: 0 };
  if (level === place.levels.length - 1) return { key: "top", n: 0 };
  return level > place.level ? { key: "up", n: level - place.level } : null;
}

// --- 고른 필과 미리 보기 - 필마다 듣는다(500행을 호버마다 다시 그리지 않게) ---

export interface PillView {
  isPicked: boolean;
  /** 올린 선택지로 바뀐다 · 올렸지만 그대로다 · 올린 것이 없다 */
  mark: "on" | "no" | null;
  text: string;
}

export interface StepStore {
  subscribe: (listener: () => void) => () => void;
  /** 고른 필(테두리) */
  pick: (ids: readonly string[]) => void;
  /** 올린 선택지 - 고른 필들에 미리 보인다 */
  preview: (map: LevelMap | null) => void;
  clear: () => void;
  read: (id: string, step: TargetStep) => string;
}

const SEPARATOR = "\n";

export function createStepStore(): StepStore {
  let picked: ReadonlySet<string> = new Set();
  let shown: LevelMap | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pick(ids) {
      picked = new Set(ids);
      notify();
    },
    preview(map) {
      if (map === shown) return;
      shown = map;
      notify();
    },
    clear() {
      if (picked.size === 0 && shown === null) return;
      picked = new Set();
      shown = null;
      notify();
    },
    // 견주기 쉽게 글 하나로 - useSyncExternalStore가 값이 같으면 다시 그리지 않는다
    read(id, step) {
      const isPicked = picked.has(id);
      if (shown === null || !isPicked) return [isPicked ? "1" : "", "", step.text].join(SEPARATOR);
      const text = readPillText(step, shown);
      return ["1", text === step.text ? "no" : "on", text].join(SEPARATOR);
    },
  };
}

export function parsePillView(value: string): PillView {
  const [isPicked, mark, ...text] = value.split(SEPARATOR);
  return { isPicked: isPicked !== "", mark: mark === "" ? null : (mark as "on" | "no"), text: text.join(SEPARATOR) };
}
