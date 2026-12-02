// 고름 → 박스 아래 단추 줄 · 더보기 · Enter의 뜻(쪼개기 먼저 §8). 화면 · 글쇠 · 확정 단추가 이 한 곳의 답을 함께 읽는다.
import type { PickSide } from "./doc-shape-model";
import { MULTI_LINK_OVERFLOW_KEYS, type MultiLinkNew, type MultiLinkOld, type MultiLinkPlan } from "./multi-link-model";

export type PickToolId = "split" | "merge_prev" | "merge_next" | "pair";

/** 손질 단추 이름의 문구 키 - 메뉴에 항목이 없어(action: null) 이름을 메뉴에서 못 읽을 때도 id가 아닌 이름을 보인다 */
export const PICK_TOOL_LABEL_KEYS: Record<PickToolId, string> = { split: "split.cutHere", merge_prev: "assign.ctx.mergePrev", merge_next: "assign.ctx.mergeNext", pair: "assign.ctx.pairPick" };

const SAME = (key: string): { "*": string } => ({ "*": key });
/** 사유를 읽는 단추 - 손질 네 개, 그리고 짝 손질이 위 · 아래 이웃과 맺는 항목(pair_prev · pair_next) */
export type PickReasonTool = PickToolId | "pair_prev" | "pair_next";
const SIDES = (key: string, base: string): { "*": string } & Partial<Record<PickReasonTool, string>> => ({ "*": key, merge_prev: `${base}Prev`, merge_next: `${base}Next`, pair_prev: `${base}Prev`, pair_next: `${base}Next` });

/**
 * 손질 단추가 흐린 까닭 - 메뉴 판정(assign-context-menu-model · split-menu-model · paper-model)이 아는 사유 → 단추 줄의 문구 키.
 * "*"는 모든 손질의 문구, 손질 이름이 있으면 그 손질만 다른 글(위 · 아래를 가려 적는다 - 단추 줄에는 "그쪽"이 가리킬 곳이 없다).
 * 새 사유가 메뉴 판정에 생기면 여기에 더한다(pick-bar-model.test.ts가 소스에서 사유를 찾아 빠진 것을 알린다)
 */
export const PICK_REASON_KEYS: Record<string, { "*": string } & Partial<Record<PickReasonTool, string>>> = {
  "assign.ctx.why.readOnly": SAME("assign.ctx.why.readOnly"),
  "assign.ctx.why.notText": SAME("assign.ctx.why.notText"),
  "assign.ctx.why.tocLine": SAME("assign.ctx.why.tocLine"),
  "assign.ctx.why.unsaved": SAME("assign.ctx.why.unsaved"),
  "assign.ctx.why.nothingToSplit": SAME("assign.ctx.why.nothingToSplit"),
  "assign.ctx.why.captionSplitOneLang": SAME("assign.ctx.why.captionSplitOneLang"),
  "assign.ctx.why.cannotMerge": SAME("assign.ctx.why.cannotMerge"),
  "assign.ctx.why.noNeighbor": SIDES("assign.ctx.why.noNeighbor", "assign.pick.why.no"),
  "assign.ctx.why.neighborNotText": SIDES("assign.ctx.why.neighborNotText", "assign.pick.why.neighborNotText"),
  "assign.ctx.why.neighborUnsaved": SIDES("assign.ctx.why.neighborUnsaved", "assign.pick.why.neighborUnsaved"),
  "split.menu.why.alreadyPaired": { "*": "split.menu.why.alreadyPaired", merge_prev: "assign.pick.why.mergeAlreadyPaired", merge_next: "assign.pick.why.mergeAlreadyPaired" },
  "split.menu.why.noLanguage": SAME("split.menu.why.noLanguage"),
  "split.menu.why.notAdjacent": SAME("split.menu.why.notAdjacent"),
  "split.menu.why.notText": SAME("split.menu.why.notText"),
  "split.noMergeKind": SAME("split.noMergeKind"),
  "split.noMergeToc": SAME("split.noMergeToc"),
  "split.noMergeCell": SAME("split.noMergeCell"),
};

/** 메뉴 판정이 낸 사유를 그 손질 단추의 문구 키로 - 표에 없는 사유는 그대로(시험이 표의 빠짐을 잡는다) */
export function readPickReasonKey(id: PickReasonTool, reasonKey: string): string {
  const row = PICK_REASON_KEYS[reasonKey];
  return row?.[id] ?? row?.["*"] ?? reasonKey;
}

/** 손질 하나 - reasonKey가 있으면 못 하는 까닭(단추는 남고 누름은 무시된다) */
export interface PickTool {
  id: PickToolId;
  reasonKey: string | null;
}

export type PickMoreId = "show_linked" | "unlink" | "tools";

/** 잇기 단추 - result는 저장 뒤 그 Old 줄의 이음(빈 목록 = 배정 취소), isEnter면 Enter가 이 단추다 */
export interface PickLink {
  kind: "link" | "replace" | "add" | "unlink";
  rowKey: string;
  unitId: number;
  targetIds: readonly number[];
  result: readonly number[];
  reasonKey: string | null;
  isEnter: boolean;
  /** 통째로 고른 New 표에 잇는다(F4 표째) - Old 표 + New 표 → Enter. 표째가 아니면 없다 */
  isTable?: true;
}

/** link_many = 여러 줄 잇기(F3), noop = 아무것도 하지 않고 까닭을 알린다(vars는 그 문구의 값) */
export type PickEnter = { kind: "link" } | { kind: "link_many" } | { kind: "confirm" } | { kind: "noop"; noticeKey: string; vars?: Record<string, string | number> } | { kind: "none" };

/** 문구 키와 그 값 - 화면이 t()로 읽는다 */
export interface PickNote {
  key: string;
  vars?: Record<string, string | number>;
}

/** 여러 줄 잇기의 미리보기(F3-R4) - Old 칸 머리 아래 띠가 그리고 Enter가 잇는다. 박스 아래 단추 줄은 없다 */
export interface PickMany {
  plan: MultiLinkPlan;
  /** 띠의 글 - "Old 3 → C-1 (모두 여기)" · "1→C-1 · 2→C-2 · 3→C-3" · 막힌 까닭 */
  note: PickNote;
  /** Enter를 막는 까닭 - 개수가 다름 · 상한 · 이을 수 없는 New · 확정을 막는 줄. 없으면 잇는다 */
  reason: PickNote | null;
  /** 범위에 쓸려 들어 잇기에서 건너뛴 확정 · 삭제 줄 수(띠에 "n줄 건너뜀") */
  skipped: number;
  isEnter: boolean;
}

export interface PickBar {
  /** 단추 줄이 붙는 박스 - 마지막에 누른 쪽 */
  at: { side: PickSide; unitId: number } | null;
  link: PickLink | null;
  /** 한쪽만 골랐다 - 반대쪽에서 이을 상대를 고르기 */
  startLink: PickSide | null;
  tools: readonly PickTool[];
  more: readonly PickMoreId[];
  enter: PickEnter;
  /** 단추 줄이 없어도 Enter를 여기서 정한다(New를 마지막에 눌렀다) - 확정 단추로 넘기지 않는다 */
  holdsEnter: boolean;
  /** Old 줄을 여럿 고른 채 New를 골랐다 - 여러 줄 잇기의 미리보기 */
  many: PickMany | null;
}

export interface PickBarState {
  canEdit: boolean;
  mode: "old" | "unsourced";
  /** 짝 · 캡션 고르는 중 */
  isPicking: boolean;
  /** Shift+클릭 여럿 고르기 중 */
  isMultiPick: boolean;
  /** 마지막에 누른 박스가 표 칸이다 - 칸 안은 잇기와 ⋯만 */
  isCell: boolean;
  last: PickSide | null;
  act: "pick" | "destination" | null;
  /** 보이는 Old 고름(그 줄) - savedTargetIds는 줄을 고른 즉시 아는 저장된 이음, blockKey는 확정을 막는 까닭 */
  old: { rowKey: string; unitId: number; isConfirmed: boolean; savedTargetIds: readonly number[]; blockKey: string | null } | null;
  /**
   * 보이는 New 고름 - targetIds는 짝까지 편 New 문장, hasSources는 그 박스에 출처가 있나, whyKey는 이을 수 없는 까닭.
   * isTable이면 머리 줄을 눌러 통째로 고른 New 표다(F4-R1) - Old 표면 Enter가 표째 잇기, 아니면 whyKey가 까닭이다(table-link-model readWholeTableWhy)
   */
  new: { unitId: number; targetIds: readonly number[]; additive: boolean; hasSources: boolean; whyKey: string | null; isTable?: boolean } | null;
  /** 마지막 박스의 손질(buildUnitMenu의 edit에서) */
  tools: readonly PickTool[];
  /**
   * Old 줄을 여럿 고른 채 고른 New가 있을 때의 계획(planMultiLink) - 없으면 여럿 고르기는 지금처럼 단추 줄 없이 위쪽 바가 맡는다.
   * labelOf는 띠에 적을 New의 이름, blockKey는 확정을 막는 줄의 까닭(참조 번호 …), whyKey는 이을 수 없는 New의 까닭, skipped는 건너뛴 줄 수
   */
  many?: { plan: MultiLinkPlan; labelOf: (target: MultiLinkNew) => string; blockKey: string | null; whyKey: string | null; skipped: number } | null;
}

const NONE: PickBar = { at: null, link: null, startLink: null, tools: [], more: [], enter: { kind: "none" }, holdsEnter: false, many: null };

const MANY_LIST_MAX = 6; // 띠의 "1→C-1 · 2→C-2 …"에 적는 짝 수 - 넘으면 "+n"으로 줄인다(띠는 한 줄이다)

/** 띠의 글 - 계획 그대로. 막힌 계획은 그 까닭이 곧 글이다 */
function readManyNote(plan: MultiLinkPlan, labelOf: (target: MultiLinkNew) => string, skipped: number): PickNote {
  if (plan.kind === "all_here") return { key: "assign.multi.allHere", vars: { n: plan.olds.length, to: labelOf(plan.target) } };
  if (plan.kind === "in_order") {
    const shown = plan.pairs.slice(0, MANY_LIST_MAX).map((pair, index) => `${index + 1}→${labelOf(pair.target)}`);
    const rest = plan.pairs.length - shown.length;
    return { key: "assign.multi.inOrder", vars: { list: [...shown, ...(rest > 0 ? [`+${rest}`] : [])].join(" · ") } };
  }
  if (plan.kind === "too_many") return { key: MULTI_LINK_OVERFLOW_KEYS[plan.of], vars: { n: plan.limit } };
  // 고른 줄이 모두 범위에 쓸려 든 확정 · 삭제 줄이다 - 이을 줄이 없다
  if (plan.oldCount === 0 && skipped > 0) return { key: "assign.multi.allSkipped" };
  return { key: "assign.multi.mismatch", vars: { old: plan.oldCount, new: plan.newCount } };
}

function buildMany(many: NonNullable<PickBarState["many"]>): PickBar {
  const { plan } = many;
  const note = readManyNote(plan, many.labelOf, many.skipped);
  const isPlanned = plan.kind === "all_here" || plan.kind === "in_order";
  // 이을 수 없는 New(제목 …)가 먼저다 - 그 박스를 빼면 개수가 달라 보인다
  const reason: PickNote | null = many.whyKey !== null ? { key: many.whyKey } : !isPlanned ? note : many.blockKey !== null ? { key: many.blockKey } : null;
  const enter: PickEnter = reason === null ? { kind: "link_many" } : { kind: "noop", noticeKey: reason.key, ...(reason.vars ? { vars: reason.vars } : {}) };
  return { ...NONE, many: { plan, note, reason, skipped: many.skipped, isEnter: reason === null }, enter, holdsEnter: true };
}

/**
 * 여러 줄 잇기 단추의 이름 - 띠의 단추와 결정 칸 맨 아래 확정 단추가 같은 글을 쓴다(누르면 하는 일이 같다). 이을 줄이 있으면 "n줄 잇기",
 * 막힌 계획은 줄 수 없이 "잇기"(누르면 까닭을 알린다)
 */
export function readManyButton(many: Pick<PickMany, "plan">): PickNote {
  const count = many.plan.kind === "all_here" ? many.plan.olds.length : many.plan.kind === "in_order" ? many.plan.pairs.length : 0;
  return count > 0 ? { key: "assign.multi.link", vars: { n: count } } : { key: "assign.pick.link" };
}

/**
 * 박스에 붙일 작은 번호(F3-R2 · R4) - New를 둘 이상 골랐을 때 Old 줄과 New 박스에 문서 순서로 1부터. 한/영 짝 New의 두 박스는 같은 번호다.
 * New가 하나면(모두 여기) 번호가 없다
 */
export function readManyNumbers(olds: readonly MultiLinkOld[], news: readonly MultiLinkNew[]): { olds: Map<string, number>; news: Map<number, number> } {
  if (news.length < 2) return { olds: new Map(), news: new Map() };
  const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;
  return {
    olds: new Map([...olds].sort(byOrder).map((row, index) => [row.rowKey, index + 1])),
    news: new Map([...news].sort(byOrder).flatMap((item, index) => (item.boxIds ?? []).map((boxId) => [boxId, index + 1] as const))),
  };
}

/** 이미 이어진 둘을 다시 누르면 끊기, Ctrl로 더했으면 더해 잇기, 이음 · 판단이 있으면 바꿔 잇기 */
function readLinkKind(old: NonNullable<PickBarState["old"]>, next: NonNullable<PickBarState["new"]>): PickLink["kind"] {
  const saved = new Set(old.savedTargetIds);
  if (next.targetIds.length > 0 && next.targetIds.every((id) => saved.has(id))) return "unlink";
  if (next.additive && saved.size > 0) return "add";
  return old.isConfirmed || saved.size > 0 ? "replace" : "link";
}

function readResult(kind: PickLink["kind"], saved: readonly number[], targetIds: readonly number[]): number[] {
  if (kind === "unlink") return saved.filter((id) => !targetIds.includes(id));
  if (kind === "add") return [...saved, ...targetIds.filter((id) => !saved.includes(id))];
  return [...targetIds];
}

export function buildPickBar(state: PickBarState): PickBar {
  if (!state.canEdit || state.last === null) return NONE;
  // Old 줄을 여럿 고른 채 New를 골랐다 - 단추 줄 대신 띠가 미리 보이고 Enter가 한 번에 잇는다(F3). 짝 · 캡션 고르기가 먼저다
  if (!state.isPicking && state.isMultiPick && state.many) return buildMany(state.many);
  // 짝 고르기 · 여럿 고르기 중에는 단추 줄이 없다 - New를 마지막에 눌렀으면 Enter도 아무것도 하지 않는다(오른쪽 칸이 New 쪽이라 확정 단추가 보이지 않는다)
  if (state.isPicking || state.isMultiPick) return state.last === "new" ? { ...NONE, holdsEnter: true } : NONE;
  const { old, last } = state;
  const next = state.new;
  const atUnit = last === "old" ? old?.unitId : next?.unitId;
  if (atUnit === undefined) return NONE;
  const at = { side: last, unitId: atUnit };
  const tools = state.isCell ? [] : state.tools;
  const extra: PickMoreId[] = state.isCell || state.tools.length > 0 ? ["tools"] : [];
  if (old !== null && next !== null) {
    const kind = readLinkKind(old, next);
    // 끊기는 막지 않는다 - 확정을 막는 까닭(참조 번호 · 캡션)은 잇는 쪽에만 걸린다
    const reasonKey = kind === "unlink" ? null : (old.blockKey ?? next.whyKey);
    // 박스를 눌렀으면 잇기(따라가기는 act를 그대로 둔다). 보낼 곳을 고른 뒤나 저장 뒤 저절로 옮긴 때는 Old가 마지막일 때만 확정이고,
    // New가 마지막이면 아무것도 하지 않는다 - New 쪽 오른쪽 칸에는 확정 단추가 없고, 저절로 고른 New에 바꿔 잇지 않는다
    const isPress = state.act === "pick";
    const enter: PickEnter = !isPress ? (last === "old" && state.mode === "old" ? { kind: "confirm" } : { kind: "none" }) : kind === "unlink" ? { kind: "noop", noticeKey: "assign.pick.alreadyLinked" } : reasonKey !== null ? { kind: "noop", noticeKey: reasonKey } : { kind: "link" };
    const link: PickLink = { kind, rowKey: old.rowKey, unitId: old.unitId, targetIds: next.targetIds, result: readResult(kind, old.savedTargetIds, next.targetIds), reasonKey, isEnter: enter.kind === "link", ...(next.isTable ? { isTable: true as const } : {}) };
    const hasLinks = last === "old" ? old.savedTargetIds.length > 0 : next.hasSources;
    return { at, link, startLink: null, tools, more: [...(hasLinks ? (["show_linked"] as const) : []), ...extra], enter, holdsEnter: true, many: null };
  }
  const hasLinks = last === "old" ? (old?.savedTargetIds.length ?? 0) > 0 : (next?.hasSources ?? false);
  const enter: PickEnter = last === "old" && state.mode === "old" ? { kind: "confirm" } : { kind: "none" };
  const more: PickMoreId[] = [...(hasLinks ? (["show_linked", "unlink"] as const) : []), ...extra];
  return { at, link: null, startLink: last === "old" ? "new" : "old", tools, more, enter, holdsEnter: true, many: null };
}

/**
 * Enter의 뜻 - 양쪽을 고른 채 박스를 눌렀으면 잇기(또는 바꿀 것이 없다는 알림), 아니면 확정 단추의 판정(primary-model)이다.
 * Old 줄을 여럿 고른 채 New를 골랐으면 여러 줄 잇기다(또는 막는 까닭의 알림). 한쪽만 New를 고른 때는 아무것도 하지 않는다. 단추 줄이 없는 때(여럿 고름 · 짝 고르기 · 아무것도 고르지 않음)는 확정 단추에 맡긴다 - New를 마지막에 눌렀으면 맡기지 않는다
 */
export function resolveEnter(bar: PickBar, primary: { kind: "confirm" | "apply_order" | "blocked"; reasonKey?: string }): PickEnter {
  if (bar.enter.kind === "link" || bar.enter.kind === "link_many" || bar.enter.kind === "noop") return bar.enter;
  if (bar.enter.kind === "none" && bar.holdsEnter) return bar.enter;
  return primary.kind === "blocked" && primary.reasonKey !== undefined && bar.at !== null ? { kind: "noop", noticeKey: primary.reasonKey } : { kind: "confirm" };
}

/** ⋯에 든 것이 그 밖의 손질 하나뿐인가 - 그러면 ⋯의 이름 · 툴팁도 그 밖의 손질이다(폭이 모자라 숨은 손질이 생기면 누를 때 목록으로 간다 - resolveMoreClick) */
export function isMoreOnlyTools(more: readonly PickMoreId[]): boolean {
  return more.length === 1 && more[0] === "tools";
}

/** ⋯를 누른 순간 - 그릴 항목이 그 밖의 손질 하나뿐이면(숨은 손질 없음) 목록을 거치지 않고 바로 우클릭 메뉴, 아니면 목록 */
export function resolveMoreClick(more: readonly PickMoreId[], hiddenTools: readonly PickToolId[]): "tools" | "list" {
  return hiddenTools.length === 0 && isMoreOnlyTools(more) ? "tools" : "list";
}
