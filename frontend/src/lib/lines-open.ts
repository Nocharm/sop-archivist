// Tree 줄 내용(펼친 문단의 줄)을 여는 규칙(P3 - 고르면 끝까지 드릴인, 아코디언) - 두 Tree가 같은 것을 쓴다.
// 고르면 그 줄의 내용이 저절로 열리고(Tree마다 하나만 - 다음 줄을 고르면 앞서 저절로 연 것은 닫힌다), 사람이 → · 점으로 연 것은 남는다.
// ←로 닫은 줄은 다시 고를 때까지 저절로 열지 않는다(고를 때만 저절로 연다). 닫히는 움직임 동안은 closing으로 남겨 그린다(lib/use-tree-fold-motion.ts).
// 찾는 동안 줄 글로 걸린 줄은 걸린 내용 줄만 보인다(planShownLines) - 여는 상태는 바꾸지 않고 그릴 때만 고르니 찾기를 지우면 원래대로다.

/** 저절로 연 내용에 그리는 줄 수 - Send 탭 묶음 글 상자(pick-panel QUOTE_LINES)와 같은 수. 나머지는 "+ n more"(→로 모두) */
export const AUTO_OPEN_LINES = 20;

export interface LinesOpen {
  /** 사람이 연 줄(→ · 점) - 고름이 바뀌어도 그대로 */
  manual: ReadonlySet<number>;
  /** 고르면서 저절로 연 줄 - Tree마다 하나 */
  auto: number | null;
  /** 앞서 저절로 열었다가 닫히는 중인 줄 - 움직임이 끝나면 settleClosing으로 뺀다 */
  closing: number | null;
  /** 사람이 닫은 줄 - 다른 줄을 고르거나 다시 열 때까지 숨은 줄 보기도 펴지 않는다(isClosedByPerson) */
  closed: number | null;
}

export const NO_LINES_OPEN: LinesOpen = { manual: new Set(), auto: null, closing: null, closed: null };

/**
 * 줄을 골랐다(누르기 · J/K · G · 찾기 결과 - Shift · Ctrl 넓히기는 부르지 않는다). 바뀐 것이 없으면 같은 값.
 * hasBelow가 거짓(펼칠 내용이 없다 - paragraph-model hasLinesBelow)이면 열지 않고 앞서 저절로 연 줄만 닫는다(사용자 요청 2026-12-07 - 고른 줄은 그림자로 띄운다)
 */
export function pickAutoOpen(state: LinesOpen, id: number, hasBelow = true): LinesOpen {
  const auto = state.manual.has(id) || !hasBelow ? null : id;
  const closed = state.closed === id ? id : null;
  if (auto === state.auto && closed === state.closed) return state;
  return { manual: state.manual, auto, closing: auto === state.auto ? state.closing : (state.auto ?? state.closing), closed };
}

/** → · 점으로 열었다 - 저절로 연 줄이면 사람의 것이 되어 다음 고름에도 남는다 */
export function openLinesByPerson(state: LinesOpen, id: number): LinesOpen {
  if (state.manual.has(id)) return state;
  return { manual: new Set([...state.manual, id]), auto: state.auto === id ? null : state.auto, closing: state.closing === id ? null : state.closing, closed: state.closed === id ? null : state.closed };
}

/** ← · 점으로 닫았다 - 다시 고를 때까지 저절로 열지 않는다. 숨은 줄 보기로만 열려 있던 줄도 닫힌 것으로 남긴다(closed) */
export function closeLinesByPerson(state: LinesOpen, id: number): LinesOpen {
  if (state.closed === id && !isLinesOpen(state, id)) return state;
  const manual = state.manual.has(id) ? new Set([...state.manual].filter((other) => other !== id)) : state.manual;
  return { manual, auto: state.auto === id ? null : state.auto, closing: state.closing === id ? null : state.closing, closed: id };
}

/** 사람이 닫은 줄인가 - 숨은 줄 보기가 고른 문단을 펼칠 때(addHiddenLinesOpen) 이 줄은 건너뛴다(사용자 보고 2026-12-10: 다시 눌러 접으면 바로 다시 펴져 튀었다) */
export function isClosedByPerson(state: LinesOpen, id: number | null): boolean {
  return id !== null && state.closed === id;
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

/** 저절로 연 줄의 수를 needed 줄까지 늘린다 - 가리킨 추천의 근거 줄이 앞 줄(AUTO_OPEN_LINES) 밖이어도 보이게(사용자 결정 2026-12-15 줄 추천 Q2). 모두(null)는 그대로 */
export function stretchLineLimit(limit: number | null, needed: number): number | null {
  return limit === null ? null : Math.max(limit, needed);
}

/**
 * 고른 줄(문단 안 reach번째까지)이 보이게 연다 - 찾기를 풀 때 걸린 줄로만 보이던 고른 줄이 닫힌 문단 · 앞 줄(AUTO_OPEN_LINES) 밖으로 사라지지 않게(사용자 요청 2026-12-16).
 * 이미 보이거나 고른 줄이 없으면(0) 같은 값
 */
export function openLinesToReach(state: LinesOpen, id: number, reach: number): LinesOpen {
  const isShown = state.manual.has(id) || (state.auto === id && reach <= AUTO_OPEN_LINES);
  return reach === 0 || isShown ? state : openLinesByPerson(state, id);
}

/** 그릴 때 열린 줄 - 사람이 연 것만이면 그 집합 그대로(행이 다시 그려지지 않게) */
export function listOpenLines(state: LinesOpen): ReadonlySet<number> {
  const extra = [state.auto, state.closing].filter((id): id is number => id !== null && !state.manual.has(id));
  return extra.length === 0 ? state.manual : new Set([...state.manual, ...extra]);
}

export interface ShownLines<R> {
  rows: readonly R[];
  /** 그리지 않은 줄 수 - "+ n more"(누르면 사람이 연 것이 되어 모두) */
  more: number;
  /** 찾기에 걸린 내용 줄만 그렸다 */
  isHitView: boolean;
}

/**
 * 그릴 내용 줄(사용자 요청 2026-12-06) - revealed(찾기에 걸려 펼쳐 보일 줄 id, assign-model findParagraphLineHits)가 있으면 닫혀 있거나 저절로 연 줄에서도 그 줄만 그린다
 * (많은 문단이 걸려도 화면이 길어지지 않게 - 나머지는 "+ n more" 한 줄). 사람이 연 줄은 모두, 그 밖에는 열려 있을 때 앞 lineLimit 줄
 */
export function planShownLines<R>(rows: readonly R[], readLineId: (row: R) => number | null, view: { isOpen: boolean; lineLimit: number | null; revealed: readonly number[] }): ShownLines<R> {
  if (view.revealed.length > 0 && (!view.isOpen || view.lineLimit !== null)) {
    const revealed = new Set(view.revealed);
    const shown = rows.filter((row) => {
      const id = readLineId(row);
      return id !== null && revealed.has(id);
    });
    return { rows: shown, more: rows.length - shown.length, isHitView: true };
  }
  if (!view.isOpen) return { rows: [], more: 0, isHitView: false };
  const shown = view.lineLimit === null ? rows : rows.slice(0, view.lineLimit);
  return { rows: shown, more: rows.length - shown.length, isHitView: false };
}
