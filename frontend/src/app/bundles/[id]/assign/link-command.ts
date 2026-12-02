// 단추 줄의 잇기에 실을 값 - 누른 New 박스의 문장(짝까지 편다)과 마지막 박스의 손질 네 개. 화면 훅(use-assign-page)이 고름에서 부른다.
import type { WrittenSentence } from "@/lib/api-sop";
import { addPartnerTargets } from "@/lib/assign-model";
import type { AssignMenuAction, AssignMenuItem } from "@/lib/assign-context-menu-model";
import { readPickReasonKey, type PickTool, type PickToolId } from "@/lib/pick-bar-model";

/**
 * 이을 문장 - 누른 것이 모두 이미 그 줄에 이어져 있으면 끊을 것(누른 것과 그 짝 가운데 이어진 것만), 아니면 짝까지 편다(addPartnerTargets).
 * 이미 이은 문장의 짝을 전에 Ctrl로 뺐으면 끊기가 그 짝을 다시 붙이지 않게
 */
export function readLinkTargets(pressed: readonly number[], saved: readonly number[], written: Map<number, WrittenSentence>): number[] {
  if (pressed.length > 0 && pressed.every((id) => saved.includes(id))) {
    const partners = pressed.map((id) => written.get(id)?.partner_target_id ?? null).filter((id): id is number => id !== null && saved.includes(id));
    return [...new Set([...pressed, ...partners])];
  }
  return addPartnerTargets([...pressed], written);
}

/** 손질 단추가 하는 일 - 한/영 짝은 앞 · 뒤 · 고르기 가운데 되는 것, 이미 짝이면 풀기 */
const PAIR_ACTIONS: readonly AssignMenuAction[] = ["pair_prev", "pair_next", "pair_pick", "unpair"];
const TOOL_ACTIONS: Record<PickToolId, readonly AssignMenuAction[]> = { split: ["split"], merge_prev: ["merge_prev"], merge_next: ["merge_next"], pair: PAIR_ACTIONS };
/** 메뉴에 그 손질의 항목이 아예 없을 때의 까닭 - 위 · 아래가 다른 언어면 합치기 항목 대신 짝 항목이 있다(buildJoin) */
const MISSING_KEYS: Record<PickToolId, string> = { split: "assign.ctx.why.nothingToSplit", merge_prev: "assign.pick.why.noPrev", merge_next: "assign.pick.why.noNext", pair: "assign.pick.why.pairNeedsLang" };
const OTHER_LANG_KEYS: Partial<Record<PickToolId, { pairAction: AssignMenuAction; key: string }>> = { merge_prev: { pairAction: "pair_prev", key: "assign.pick.why.otherLangPrev" }, merge_next: { pairAction: "pair_next", key: "assign.pick.why.otherLangNext" } };
/** 문장이 아닌 대상은 네 손질 모두 항목이 없다 - 이웃 · 길이 탓이 아니라 대상 탓이다 */
const WHOLE_UNIT_KINDS: ReadonlySet<string> = new Set(["table", "figure"]);

function readMissingKey(id: PickToolId, items: readonly AssignMenuItem[], kind: string | undefined): string {
  if (kind !== undefined && WHOLE_UNIT_KINDS.has(kind)) return "assign.pick.why.notSentence";
  if (kind === "caption" && (id === "merge_prev" || id === "merge_next" || id === "pair")) return "assign.pick.why.captionNoJoin";
  const other = OTHER_LANG_KEYS[id];
  const pairItem = other ? items.find((item) => item.action === other.pairAction) : undefined;
  if (!other || !pairItem) return MISSING_KEYS[id];
  // 짝 항목이 켜져 있을 때만 "합치지 않고 짝으로" - 꺼졌으면(이미 짝 · 읽기 전용 · 저장 전 고름 …) 그 까닭이 실제 까닭이다
  return pairItem.enabled ? other.key : readPickReasonKey(id, pairItem.reasonKey ?? other.key);
}

/** 손질 넷과 각각 할 일 - 다듬기 메뉴(buildUnitMenu의 edit)에서 고른다. 되는 것이 없으면 첫 항목의 까닭, 항목이 없으면 그 까닭(readMissingKey). 까닭은 단추 줄 문구 키(readPickReasonKey) */
export function readPickTools(items: readonly AssignMenuItem[], kind?: string): Array<PickTool & { action: AssignMenuAction | null }> {
  return (Object.keys(TOOL_ACTIONS) as PickToolId[]).map((id) => {
    const found = TOOL_ACTIONS[id].flatMap((action) => items.filter((item) => item.action === action));
    const item = found.find((candidate) => candidate.enabled) ?? found[0];
    if (!item) return { id, reasonKey: readMissingKey(id, items, kind), action: null };
    // 짝 손질은 위 · 아래 이웃 항목이면 그 쪽의 문구로 읽는다("그쪽"이 가리킬 곳이 단추 줄에는 없다)
    const reasonTool = item.action === "pair_prev" || item.action === "pair_next" ? item.action : id;
    return { id, reasonKey: item.enabled ? null : readPickReasonKey(reasonTool, item.reasonKey ?? MISSING_KEYS[id]), action: item.action };
  });
}
