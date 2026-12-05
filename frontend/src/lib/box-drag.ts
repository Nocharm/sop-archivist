// 상자 전체를 끄는 공통 포인터 끌기 엔진 - 손잡이 없이 4px 넘게 움직이면 끌기, 한 줄 표가 따라오고 놓을 자리 표시는 DOM 속성과 점 달린 선 하나로만 한다.
// 놓을 자리의 글(이유 · 갈 곳)은 화면 밖 상태 글(drag-status)에 둔다 - 읽기 프로그램과 스모크가 같은 글을 읽는다. 표 끝에는 갈 곳만 짧게(dest, 놓을 수 있을 때).
// React를 모른다(React 상태를 프레임마다 바꾸지 않는다). 쓰는 쪽은 `attachBoxDrag`나 `useBoxDrag`로 붙인다.
// 설계: 2026-11-16-drag-and-drop §4, 모양은 2026-11-20-assign-mockup1 D7 (태그 `v1-final`의 docs/architecture/decisions.md)
import { createDropLine, type DropLine, type DropLineAt } from "@/lib/drop-line";

export const DRAG_THRESHOLD_PX = 4;
export const DRAG_GUARD_SELECTOR = "button, a, input, select, textarea, [role='slider'], [data-no-drag]";
/** 손잡이 - 상자 안의 이것을 눌러 시작한 끌기는 손잡이 끌기(handleOnly)만 받고, 상자 전체 끌기는 받지 않는다(짝 카드 안 순서, 설계 2026-11-20 D8) */
export const DRAG_HANDLE_SELECTOR = "[data-drag-handle]";
export const EDGE_SCROLL_ZONE_PX = 44; // 가장자리에서 이 안이면 스크롤
export const EDGE_SCROLL_STEP_PX = 9; // 프레임마다
/** 스크롤 칸 위아래 바깥으로 이만큼까지는 아직 그 칸을 민다 - 칸 밖으로 살짝 나가도 스크롤이 끊기지 않게 */
export const EDGE_SCROLL_OUTSIDE_PX = 24;
const CARD_OFFSET_X_PX = 14;
const CARD_OFFSET_Y_PX = 12;
const DRAG_BOX_SELECTOR = "[data-drag-box]";

export interface DragPoint { x: number; y: number } // clientX·clientY
export interface DragCard { id: string; text: string; count: string | null } // count는 이미 번역한 글("3 lines")
/** 끄는 도중 누르고 있는 글쇠 - add는 Ctrl 또는 ⌘(맥에서 Ctrl+누름은 우클릭이라 끌기가 시작되지 않는다). 놓기의 뜻을 바꾸는 화면이 읽는다(Assign: 더해 잇기) */
export interface DragKeys { add: boolean }
/**
 * state "ok" = 놓을 수 있음, "refused" = 못 놓음(note가 이유), "none" = 놓을 자리 밖. note는 상태 글로만 간다.
 * dest는 표 끝에 짧게 보일 갈 곳("→ 5.2 · indent", "→ link") - ok일 때만 그린다. 거절 이유는 표에 적지 않는다(놓으면 알림).
 * target은 테두리를 그릴 상자(없어도 된다), line은 두 줄 사이 놓을 자리 선(없으면 선을 감춘다)
 */
export interface DragHover { state: "ok" | "refused" | "none"; note?: string; dest?: string; target?: HTMLElement | null; line?: DropLineAt | null }
export interface BoxDragConfig<S> {
  /** 참이면 손잡이(DRAG_HANDLE_SELECTOR) 안에서 누른 것만, 거짓 · 없음이면 손잡이 밖에서 누른 것만 받는다 - 한 root에 두 끌기를 붙여도 한 누름을 다투지 않는다 */
  handleOnly?: boolean;
  pick: (event: PointerEvent) => S | null; // 끌 것이 없거나 읽기 전용이면 null
  getCard: (source: S) => DragCard;
  getScrollers: () => readonly HTMLElement[]; // 출발 칸과 다른 스크롤 칸도 넣을 수 있다 - 포인터가 든 칸만 민다
  onStart?: (source: S, start: DragPoint) => void; // 문턱을 넘은 뒤 한 번
  onMove: (source: S, point: DragPoint, start: DragPoint, keys: DragKeys) => DragHover; // pointermove마다, 자동 스크롤로 밀린 뒤에도, 끄는 도중 Ctrl · ⌘를 누르고 뗄 때도
  onDrop: (source: S, point: DragPoint, start: DragPoint, keys: DragKeys) => void; // 놓았을 때만(취소는 부르지 않는다)
  onEnd?: (source: S, cancelled: boolean) => void; // 놓기·취소 뒤 한 번 - 표시 치우기
  onRefusedDrop?: (note: string) => void; // 못 놓는 자리(이유가 있는 refused)에 놓았을 때 한 번 - useBoxDrag가 알림을 붙인다
}

export function canStartDrag(press: Pick<PointerEvent, "button" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "pointerType">, isGuarded: boolean): boolean {
  // Shift · Ctrl · ⌘ 누름은 고르기(범위 · 하나씩)일 뿐이라 끌기를 시작하지 않는다(사용자 요청 2026-12-05 P1). Alt는 글자 긁기, Ctrl+클릭은 macOS 우클릭, 터치는 스크롤과 겹쳐 끌지 않는다. ⌘도 Ctrl과 같은 뜻이라(하나 더하기 · 빼기의 누름, 끄는 도중이면 더하기) 누른 채로는 시작하지 않는다
  return press.button === 0 && !press.altKey && !press.ctrlKey && !press.metaKey && !press.shiftKey && press.pointerType === "mouse" && !isGuarded;
}

/** Shift · Ctrl · ⌘로 누른 고르기 누름인가(Alt는 글자 긁기라 아니다) - 이때는 브라우저 글자 고르기(범위 파란 칠)가 같이 시작되지 않게 막는다 */
export function isModifierSelectPress(press: Pick<PointerEvent, "button" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">): boolean {
  return press.button === 0 && !press.altKey && (press.shiftKey || press.ctrlKey || press.metaKey);
}

/** Shift · Ctrl · ⌘ 누름이면 mousedown 기본 동작(글자 범위 칠 · 초점 옮김)을 막고 초점만 줄을 품은 자리로 옮긴다 - Tree 줄처럼 끌기 상자가 아닌 고르기 줄의 onMouseDown에 쓴다 */
export function preventModifierSelect(event: Pick<MouseEvent, "button" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "preventDefault" | "currentTarget">): void {
  if (!isModifierSelectPress(event)) return;
  event.preventDefault();
  (event.currentTarget instanceof Element ? event.currentTarget.closest<HTMLElement>("[tabindex]") : null)?.focus({ preventScroll: true });
}

/** 가로로 넘치는 상자(넓은 표 등)의 가로 스크롤 막대를 눌렀나 - 막대 누름은 그 상자가 target이고 자리는 글 상자(client) 아래다. 막대만 빼고 상자 안은 그대로 끈다 */
export function isOnHorizontalScrollbar(el: Element | null, clientY: number): boolean {
  if (!el || el.scrollWidth <= el.clientWidth) return false;
  return clientY > el.getBoundingClientRect().top + el.clientTop + el.clientHeight;
}

/** 이 누름을 이 끌기가 받나 - 손잡이 끌기는 손잡이 안의 누름만, 상자 전체 끌기는 손잡이 밖의 누름만 */
export function isPressForConfig(isOnHandle: boolean, handleOnly: boolean): boolean {
  return isOnHandle === handleOnly;
}

export function hasPassedThreshold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
}

/** 표의 왼쪽 x - 포인터 오른쪽에 두되 창 오른쪽을 넘으면 포인터 왼쪽으로 넘긴다(창 오른쪽 끝 가까이에서 표가 창 밖으로 나가지 않게) */
export function getCardLeft(pointerX: number, cardWidth: number, viewportWidth: number): number {
  const right = pointerX + CARD_OFFSET_X_PX;
  if (right + cardWidth <= viewportWidth) return right;
  return Math.max(0, pointerX - CARD_OFFSET_X_PX - cardWidth);
}

export function getEdgeScrollDir(point: DragPoint, frame: { left: number; right: number; top: number; bottom: number }): -1 | 0 | 1 {
  if (point.x < frame.left || point.x > frame.right) return 0;
  if (point.y < frame.top - EDGE_SCROLL_OUTSIDE_PX || point.y > frame.bottom + EDGE_SCROLL_OUTSIDE_PX) return 0;
  if (point.y - frame.top < EDGE_SCROLL_ZONE_PX) return -1;
  if (frame.bottom - point.y < EDGE_SCROLL_ZONE_PX) return 1;
  return 0;
}

export function isBoxDragActive(): boolean {
  return document.documentElement.hasAttribute("data-box-drag");
}

/**
 * 포인터 밑에서 끌기가 읽을 요소 - 위에서부터 보되 data-drag-pass(끌기가 지나치는 것, 예: 클릭 배치의 틈 띠)는 건너뛴다.
 * 놓을 때는 html의 data-box-drag가 이미 걷혀 CSS pointer-events로 비켜 세울 수 없어서 여기서 거른다
 */
export function pickUnderPoint(stack: readonly Element[], selector: string): HTMLElement | null {
  const el = stack.find((candidate) => !candidate.closest("[data-drag-pass]"));
  return el instanceof HTMLElement ? el.closest<HTMLElement>(selector) : null;
}

export function findUnderPoint(point: DragPoint, selector: string): HTMLElement | null {
  return pickUnderPoint(document.elementsFromPoint(point.x, point.y), selector);
}

// --- Alt 글자 긁기 모드와 상태 글: 붙은 root가 하나라도 있는 동안만 리스너·상태 글을 둔다 ---

let attachedCount = 0;
let altDown = false;
let altPressedOnBox = false; // Alt를 누른 채 상자를 눌렀다 - 그 keyup이 메뉴 막대로 포커스를 훔치지 않게 막는다

function hasTextSelected(): boolean {
  const selection = window.getSelection();
  return selection !== null && selection.rangeCount > 0 && !selection.isCollapsed;
}

function syncSelectMode(): void {
  document.documentElement.toggleAttribute("data-box-select", altDown || hasTextSelected());
}

function handleAltKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Alt") return;
  altDown = true;
  syncSelectMode();
}

function handleAltKeyUp(event: KeyboardEvent): void {
  if (event.key !== "Alt") return;
  altDown = false;
  if (altPressedOnBox) event.preventDefault();
  altPressedOnBox = false;
  syncSelectMode();
}

function handleWindowBlur(): void {
  altDown = false;
  altPressedOnBox = false;
  syncSelectMode();
}

// 화면 밖 상태 글 - 붙은 root가 있는 동안 하나만 둔다(끌기마다 새로 만들면 읽기 프로그램이 첫 글을 놓친다)
let statusEl: HTMLElement | null = null;

function addStatus(): void {
  statusEl = document.createElement("div");
  statusEl.className = "drag-status";
  statusEl.dataset.testid = "drag-status";
  statusEl.setAttribute("role", "status");
  document.body.append(statusEl);
}

function setStatus(text: string): void {
  if (statusEl && statusEl.textContent !== text) statusEl.textContent = text;
}

function addAltModeListeners(): void {
  window.addEventListener("keydown", handleAltKeyDown);
  window.addEventListener("keyup", handleAltKeyUp);
  window.addEventListener("blur", handleWindowBlur);
  document.addEventListener("selectionchange", syncSelectMode);
}

function removeAltModeListeners(): void {
  window.removeEventListener("keydown", handleAltKeyDown);
  window.removeEventListener("keyup", handleAltKeyUp);
  window.removeEventListener("blur", handleWindowBlur);
  document.removeEventListener("selectionchange", syncSelectMode);
  altDown = false;
  altPressedOnBox = false;
  document.documentElement.removeAttribute("data-box-select");
}

// --- 끌려가는 표(한 줄: id · 글 말줄임 · 개수) ---

export interface CardView {
  el: HTMLElement;
  dest: HTMLElement; // 끝의 갈 곳 - 없으면 hidden
  width: number; // 갈 곳이 바뀔 때만 다시 잰다
}

/** 한 줄 표(id · 글 말줄임 · 개수 · 갈 곳) - 붙이지 않은 채 돌려준다. 폭은 붙인 뒤 applyCardDest가 잰다 */
export function buildCard(card: DragCard): CardView {
  const el = document.createElement("div");
  el.className = "drag-card";
  el.dataset.testid = "drag-card";
  // 글은 textContent로만 넣는다(원문이 HTML처럼 보여도 요소가 되지 않는다)
  const add = (className: string, text: string) => {
    const child = document.createElement("span");
    child.className = className;
    child.textContent = text;
    el.append(child);
  };
  add("drag-card-id", card.id);
  add("drag-card-text", card.text);
  if (card.count !== null) add("drag-card-count", card.count);
  const dest = document.createElement("span");
  dest.className = "drag-card-dest";
  dest.hidden = true;
  el.append(dest);
  return { el, dest, width: 0 };
}

/** 표 끝의 갈 곳을 바꾼다 - 놓을 수 있는 자리의 짧은 글만, 거절 · 자리 밖이면 감춘다. 글이 바뀌면 폭을 다시 잰다 */
export function applyCardDest(view: CardView, hover: DragHover): void {
  const text = hover.state === "ok" ? (hover.dest ?? "") : "";
  if (view.dest.textContent === text) return;
  view.dest.textContent = text;
  view.dest.hidden = text === "";
  view.width = view.el.offsetWidth;
}

function applyHover(view: CardView, hover: DragHover, previous: HTMLElement | null): HTMLElement | null {
  const isRefused = hover.state === "refused";
  view.el.toggleAttribute("data-refused", isRefused);
  // 커서도 거절을 말한다(motion.css) - 값이 바뀔 때만 쓴다
  const flag = isRefused ? "refused" : "";
  if (document.documentElement.getAttribute("data-box-drag") !== flag) document.documentElement.setAttribute("data-box-drag", flag);
  setStatus(hover.note ?? "");
  applyCardDest(view, hover);
  const target = hover.state === "none" ? null : (hover.target ?? null);
  if (previous && previous !== target) delete previous.dataset.drop;
  if (target) target.dataset.drop = hover.state === "ok" ? "over" : "refused";
  return target;
}

// --- 끌기 본체 ---

let dragLive = false; // 한 번에 하나만 끈다

interface Session {
  abort: () => void;
}

/** 수정 키 누름 동안 글자 고르기를 막는다 - selectstart를 막고 이미 고른 글자도 푼다. 누름이 끝나면(pointerup · cancel) 거둔다 */
function blockModifierSelect(): void {
  const block = (event: Event) => event.preventDefault();
  const release = () => {
    window.removeEventListener("selectstart", block, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
  };
  window.getSelection()?.removeAllRanges();
  window.addEventListener("selectstart", block, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
}

export function attachBoxDrag<S>(root: HTMLElement, config: BoxDragConfig<S>): () => void {
  let session: Session | null = null;

  function handlePointerDown(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (event.altKey && target?.closest(DRAG_BOX_SELECTOR)) altPressedOnBox = true;
    if (target?.closest(DRAG_BOX_SELECTOR) && isModifierSelectPress(event)) blockModifierSelect();
    if (dragLive || session) return;
    if (!isPressForConfig(target?.closest(DRAG_HANDLE_SELECTOR) != null, config.handleOnly === true)) return;
    if (!canStartDrag(event, target?.closest(DRAG_GUARD_SELECTOR) != null || isOnHorizontalScrollbar(target, event.clientY))) return;
    const source = config.pick(event);
    if (source === null) return;
    // 누르는 동안 selectstart를 막으니 브라우저가 누름으로 하던 "고른 글자 풀기"를 여기서 한다 - 남겨 두면 고른 글자가 있는 동안 클릭을 받지 않는 화면(Paper)이 죽는다.
    // Alt 누름은 여기까지 오지 않는다(canStartDrag) - 글자 긁기는 선택을 지킨다
    window.getSelection()?.removeAllRanges();
    session = startSession(source, { x: event.clientX, y: event.clientY });
  }

  // Shift+누르기의 범위 칠(고른 글자 늘리기)은 selectstart를 거치지 않는 mousedown 기본 동작이라 여기서 막는다. 막으면 초점도 옮겨지지 않으니 줄을 품은 초점 자리로 직접 옮긴다
  function handleMouseDown(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest(DRAG_BOX_SELECTOR) || !isModifierSelectPress(event)) return;
    event.preventDefault();
    target.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
  }

  function startSession(source: S, start: DragPoint): Session {
    let last = start;
    let on = false;
    // 끄는 도중의 Ctrl · ⌘ - 포인터 이벤트가 실어 온 값이 기준이고, 포인터를 멈춘 채 누르고 떼는 것은 글쇠 이벤트로 따라간다(시작 때의 Ctrl은 canStartDrag가 막는다)
    let keys: DragKeys = { add: false };
    let view: CardView | null = null;
    let hoverTarget: HTMLElement | null = null;
    let lastHover: DragHover | null = null;
    let line: DropLine | null = null; // 처음 선을 그을 때 root에 붙인다
    let raf = 0;

    // pointerdown에서 preventDefault를 부르지 않는다(포커스 이동과 바깥 누름으로 닫히는 메뉴가 깨진다) - 글자 긁힘은 selectstart·dragstart로 막는다
    const block = (event: Event) => event.preventDefault();

    function render(): void {
      if (!view) return;
      lastHover = config.onMove(source, last, start, keys);
      hoverTarget = applyHover(view, lastHover, hoverTarget);
      if (lastHover.line) (line ??= createDropLine(root)).show(lastHover.line);
      else line?.hide();
      view.el.style.transform = `translate(${getCardLeft(last.x, view.width, window.innerWidth)}px, ${last.y + CARD_OFFSET_Y_PX}px)`;
    }

    function tick(): void {
      let scrolled = false;
      for (const scroller of config.getScrollers()) {
        const dir = getEdgeScrollDir(last, scroller.getBoundingClientRect());
        if (dir === 0) continue;
        const before = scroller.scrollTop;
        scroller.scrollTop += dir * EDGE_SCROLL_STEP_PX;
        if (scroller.scrollTop !== before) scrolled = true;
      }
      if (scrolled) render(); // 스크롤로 밀려 포인터 밑의 줄이 바뀌었다
      raf = window.requestAnimationFrame(tick);
    }

    function handleMove(event: PointerEvent): void {
      last = { x: event.clientX, y: event.clientY };
      keys = { add: event.ctrlKey || event.metaKey };
      if (!on) {
        if (!hasPassedThreshold(last.x - start.x, last.y - start.y)) return;
        on = true;
        dragLive = true;
        window.getSelection()?.removeAllRanges();
        document.documentElement.setAttribute("data-box-drag", "");
        view = buildCard(config.getCard(source));
        document.body.append(view.el);
        view.width = view.el.offsetWidth;
        config.onStart?.(source, start);
        raf = window.requestAnimationFrame(tick);
      }
      render();
    }

    function handleKey(event: KeyboardEvent): void {
      // 끄는 도중 Ctrl · ⌘를 누르고 뗌 - 포인터가 멈춰 있어도 놓을 자리의 뜻(표 끝 글)을 바로 다시 읽는다. 글쇠는 삼키지 않는다
      if (on && (event.key === "Control" || event.key === "Meta")) {
        const add = event.type === "keydown";
        if (keys.add !== add) {
          keys = { add };
          render();
        }
        return;
      }
      // 아직 끌기가 아닌 누름에서는 Esc를 건드리지 않는다 - 줄의 Esc(고름 놓기)·메뉴 닫기가 그대로 받고, 누름은 끌기나 클릭이 될 수 있다
      if (event.type !== "keydown" || event.key !== "Escape" || !on) return;
      event.preventDefault();
      event.stopPropagation();
      stop(true);
    }

    const handleUp = (event: PointerEvent) => {
      last = { x: event.clientX, y: event.clientY }; // 놓은 자리가 마지막 move와 다를 수 있다
      keys = { add: event.ctrlKey || event.metaKey };
      stop(false);
    };
    const handleCancel = () => stop(true);
    // Alt-Tab이나 포커스 가로채기 뒤에는 pointerup이 오지 않는다 - 취소하지 않으면 user-select: none과 grabbing이 남는다
    const handleHide = () => {
      if (document.visibilityState === "hidden") stop(true);
    };

    function stop(cancelled: boolean): void {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
      window.removeEventListener("blur", handleCancel);
      document.removeEventListener("visibilitychange", handleHide);
      window.removeEventListener("keydown", handleKey, true);
      window.removeEventListener("keyup", handleKey, true);
      window.removeEventListener("selectstart", block, true);
      window.removeEventListener("dragstart", block, true);
      window.cancelAnimationFrame(raf);
      session = null;
      if (!on) return;
      on = false;
      dragLive = false;
      if (hoverTarget) delete hoverTarget.dataset.drop;
      hoverTarget = null;
      view?.el.remove();
      view = null;
      line?.remove();
      line = null;
      setStatus("");
      document.documentElement.removeAttribute("data-box-drag");
      // 놓은 자리에서 뒤따르는 click 한 번을 삼킨다 - 타이머로 거두어 아무것도 안 눌렀을 때 다음 클릭이 먹히지 않게
      const swallow = (event: Event) => {
        event.stopPropagation();
        event.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      // 못 놓는 자리에 놓으면 그 이유를 한 번 알린다(설계 D7 확인할 것 3) - 끄는 동안은 상태 글에만 있었다
      const refusal = !cancelled && lastHover?.state === "refused" ? lastHover.note : undefined;
      // onDrop이 던져도 표시는 치운다 - 오류는 그대로 올라간다
      try {
        if (!cancelled) config.onDrop(source, last, start, keys);
        if (refusal) config.onRefusedDrop?.(refusal);
      } finally {
        config.onEnd?.(source, cancelled);
      }
    }

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
    window.addEventListener("blur", handleCancel);
    document.addEventListener("visibilitychange", handleHide);
    window.addEventListener("keydown", handleKey, true);
    window.addEventListener("keyup", handleKey, true);
    window.addEventListener("selectstart", block, true);
    window.addEventListener("dragstart", block, true);
    return { abort: () => stop(true) };
  }

  root.addEventListener("pointerdown", handlePointerDown);
  root.addEventListener("mousedown", handleMouseDown);
  if (attachedCount++ === 0) {
    addAltModeListeners();
    addStatus();
  }

  return () => {
    root.removeEventListener("pointerdown", handlePointerDown);
    root.removeEventListener("mousedown", handleMouseDown);
    session?.abort();
    if (--attachedCount === 0) {
      removeAltModeListeners();
      statusEl?.remove();
      statusEl = null;
    }
  };
}
