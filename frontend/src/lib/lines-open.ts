// Tree 줄 내용(As-is 묶음의 줄 글 · To-be 섹션의 글)을 여는 규칙(P3 - 고르면 끝까지 드릴인, 아코디언) - 두 Tree가 같은 것을 쓴다.
// 고르면 그 줄의 내용이 저절로 열리고(Tree마다 하나만 - 다음 줄을 고르면 앞서 저절로 연 것은 닫힌다), 사람이 → · 점으로 연 것은 남는다.
// ←로 닫은 줄은 다시 고를 때까지 저절로 열지 않는다(고를 때만 저절로 연다). 닫히는 움직임 동안은 closing으로 남겨 그린다(lib/use-tree-fold-motion.ts).

/** 저절로 연 내용에 그리는 줄 수 - Send 탭 묶음 글 상자(pick-panel QUOTE_LINES)와 같은 수. 나머지는 "+ n more"(→로 모두) */
export const AUTO_OPEN_LINES = 20;

export interface LinesOpen {
  /** 사람이 연 줄(→ · 점) - 고름이 바뀌어도 그대로 */
  manual: ReadonlySet<number>;
  /** 고르면서 저절로 연 줄 - Tree마다 하나 */
  auto: number | null;
  /** 앞서 저절로 열었다가 닫히는 중인 줄 - 움직임이 끝나면 settleClosing으로 뺀다 */
  closing: number | null;
}

export const NO_LINES_OPEN: LinesOpen = { manual: new Set(), auto: null, closing: null };

/** 줄을 골랐다(누르기 · J/K · G · 찾기 결과 - Shift · Ctrl 넓히기는 부르지 않는다). 바뀐 것이 없으면 같은 값 */
export function pickAutoOpen(state: LinesOpen, id: number): LinesOpen {
  const auto = state.manual.has(id) ? null : id;
  if (auto === state.auto) return state;
  return { manual: state.manual, auto, closing: state.auto ?? state.closing };
}

/** → · 점으로 열었다 - 저절로 연 줄이면 사람의 것이 되어 다음 고름에도 남는다 */
export function openLinesByPerson(state: LinesOpen, id: number): LinesOpen {
  if (state.manual.has(id)) return state;
  return { manual: new Set([...state.manual, id]), auto: state.auto === id ? null : state.auto, closing: state.closing === id ? null : state.closing };
}

/** ← · 점으로 닫았다 - 다시 고를 때까지 저절로 열지 않는다 */
export function closeLinesByPerson(state: LinesOpen, id: number): LinesOpen {
  if (!isLinesOpen(state, id)) return state;
  const manual = state.manual.has(id) ? new Set([...state.manual].filter((other) => other !== id)) : state.manual;
  return { manual, auto: state.auto === id ? null : state.auto, closing: state.closing === id ? null : state.closing };
}

/** 닫히는 움직임이 끝났다 - 그 줄이 아직 닫히는 중이면 뺀다(그사이 다른 줄이 닫히기 시작했으면 그대로) */
export function settleClosing(state: LinesOpen, id: number): LinesOpen {
  return state.closing === id ? { ...state, closing: null } : state;
}

export function isLinesOpen(state: LinesOpen, id: number): boolean {
  return state.manual.has(id) || state.auto === id || state.closing === id;
}

/** 열린 줄에 그릴 줄 수 - 저절로 연 줄은 앞 줄만(AUTO_OPEN_LINES), 사람이 연 줄(manual)은 모두(null) */
export function readLineLimit(manual: ReadonlySet<number>, id: number): number | null {
  return manual.has(id) ? null : AUTO_OPEN_LINES;
}

/** 그릴 때 열린 줄 - 사람이 연 것만이면 그 집합 그대로(행이 다시 그려지지 않게) */
export function listOpenLines(state: LinesOpen): ReadonlySet<number> {
  const extra = [state.auto, state.closing].filter((id): id is number => id !== null && !state.manual.has(id));
  return extra.length === 0 ? state.manual : new Set([...state.manual, ...extra]);
}
