// 보낸 뒤 다음 안 보낸 묶음으로 넘어가는 움직임의 시간 · 글쇠 판정(사용자 요청 2026-12-06) - 확정 표시를 잠깐 보인 뒤 넘어간다.
// 상태 · 타이머는 lib/use-advance-motion.ts, 그리는 곳은 배정 화면(As-is 줄의 ✓ · 차오르는 띠, Send 탭 보낸 곳 카드, 선 띠의 저장 선, 오른쪽 칸 내용 바뀜).
import type { AssignKeyId } from "@/lib/assign-keys";

export const ADVANCE_DWELL_MS = 400; // ms - 확정 표시(✓ · 띠 · 저장 선)가 읽힐 만큼 머문다. 350~450 사이 - 짧으면 확정이 안 보이고 길면 손이 기다린다
export const ADVANCE_DWELL_REDUCED_MS = 150; // ms - 움직임 줄이기: 움직임 없이 확정 표시만 짧게. 0이면 확정을 볼 틈이 없다
export const ADVANCE_ARRIVE_MS = 180; // ms - 넘어간 뒤 오른쪽 칸 내용 · 커서 줄 칠이 바뀌는 시간(styles/assign.css asg-arrive와 같게). 150~200
export const ADVANCE_SMOOTH_MAX_SCREENS = 2; // 칸 높이의 몇 배까지 부드럽게 굴리나 - 그보다 멀면 바로 간다(긴 굴림은 사람을 기다리게 한다)

/** 넘어가기 전에 몇 ms 머무나 - null이면 넘어가지 않는다(단추로 보냄 · 줄을 보냄 - 줄은 그 묶음의 남은 줄을 이어 본다) */
export function readAdvanceDwell({ advance, nLines, isReduced }: { advance: boolean; nLines: number; isReduced: boolean }): number | null {
  if (!advance || nLines > 0) return null;
  return isReduced ? ADVANCE_DWELL_REDUCED_MS : ADVANCE_DWELL_MS;
}

// 머무는 동안 넘어가기를 바로 끝내고 버리는 글쇠 - 보내는 글쇠다. 끝내지 않으면 방금 보낸 묶음에 또 보내고, 새 묶음에서 처리하면 사람이 보지도 않은 묶음에 보낸다(두 번 보내기 방지)
const FINISH_KEYS: ReadonlySet<AssignKeyId> = new Set(["assign", "also", "pick_0", "pick_1", "pick_2", "pick_3", "deleted"]);
// 머무는 동안 넘어가기를 버리고 그대로 듣는 글쇠 - 커서를 옮기는 글쇠와 되돌리기 · 다시 하기(그 답이 커서를 옮긴다 - 넘어가면 두 번 튄다, 검토 L1)
const CANCEL_KEYS: ReadonlySet<AssignKeyId> = new Set(["move_next", "move_prev", "extend_next", "extend_prev", "next_unassigned", "undo", "redo"]);

export type DwellKeyAction = "finish" | "cancel" | "pass";

/** 머무는 동안 누른 글쇠 - finish: 바로 넘어가고 글쇠는 버린다, cancel: 넘어가기를 버리고 글쇠를 따른다, pass: 넘어가기와 상관없이 듣는다(탭 · 찾기 · 펼치기 …) */
export function readDwellKey(id: AssignKeyId): DwellKeyAction {
  if (FINISH_KEYS.has(id)) return "finish";
  if (CANCEL_KEYS.has(id)) return "cancel";
  return "pass";
}

/** 머무는 중인가 - 보낼 때의 고름이 그대로일 때만. 누르기 · 찾기 · 원본 문단처럼 고름을 바꾼 입력이 있으면 넘어가지 않는다 */
export function isAdvanceLive<P>(pending: { pick: P } | null, pick: P): boolean {
  return pending !== null && pending.pick === pick;
}

/** 넘어갈 때 As-is Tree를 굴리는 방식 - distance는 새 줄이 칸 안에 들기까지 남은 거리(px), viewport는 칸 높이(px). 멀거나 움직임 줄이기면 바로 */
export function readScrollBehavior(distance: number, viewport: number, isReduced: boolean): ScrollBehavior {
  if (isReduced || viewport <= 0) return "auto";
  return distance <= viewport * ADVANCE_SMOOTH_MAX_SCREENS ? "smooth" : "auto";
}
