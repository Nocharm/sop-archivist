// 두 Tree의 눈높이 고정(사용자 결정 2026-12-15 시안 B) - 줄이 끼어들거나 빠지는 바꿈(숨은 줄 보기 켜고 끄기) 앞에 줄 목록마다 기준 줄의 화면 높이를 재 두고,
// 바뀐 뒤 그 높이로 굴려 되돌린 다음 보이던 줄만 새 자리로 미끄러지게 한다(FLIP). 기준은 칸 안에 보이는 고름 - 문단 안에서 따로 고른 줄, 없으면 고른 문단(As-is 커서 · To-be 고름), 그것도 없으면 맨 위에 보이는 줄.
// 숨은 줄이 고른 줄 위에 끼어 고른 줄이 화면 밖으로 밀렸다(데모 To-be 1,015px - 2026-12-15 조사). 재는 것은 칸에 보이는 줄뿐이다(큰 묶음에서도 수십 줄).
import { parseDurationMs } from "@/lib/unwrap-motion";

const LIST_SELECTOR = "[data-fold-motion]"; // 두 Tree의 줄 목록(굴리는 칸) - 줄 · 글 덩이가 평평한 자식이다
const PICKED_SELECTORS = [".asg-line[data-selected]", ".tree-row:is([data-cursor], [data-picked])"]; // 앞의 것부터 - 고른 줄이 제 문단 행보다 먼저다

export interface TreePin {
  body: HTMLElement;
  /** 기준 줄과 그 칸 안 높이(px, 칸 위 끝에서) - 앞의 것이 빠졌으면(숨은 줄을 고른 채 끔) 다음 것 */
  anchors: (readonly [HTMLElement, number])[];
  /** 칸에 보이던 줄 · 글 덩이의 칸 안 높이 - 미끄러짐의 출발점 */
  tops: Map<HTMLElement, number>;
}

export interface PinMotion {
  ms: number;
  easing: string;
}

/** 미끄러짐의 시간 · 곡선 - 접기 움직임과 같은 토큰(--dur-base · --ease-enter). 움직임 줄이기 · animate가 없는 곳이면 null(굴려 되돌리기만) */
export function readPinMotion(): PinMotion | null {
  if (typeof Element === "undefined" || typeof Element.prototype.animate !== "function") return null;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
  const style = getComputedStyle(document.documentElement);
  const ms = parseDurationMs(style.getPropertyValue("--dur-base"));
  return ms > 0 ? { ms, easing: style.getPropertyValue("--ease-enter").trim() || "ease-out" } : null;
}

/** 칸 위 끝에 걸친 첫 자식 - 자식은 위에서 아래 차례라 반으로 나눠 찾는다(수천 줄이어도 몇 번만 잰다) */
export function findFirstShown(children: HTMLCollection, viewTop: number): number {
  let low = 0;
  let high = children.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (children[mid].getBoundingClientRect().bottom <= viewTop) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** 그 꼴로 칸 안에 보이는 첫 줄과 높이 - 여럿 골랐으면 화면 밖의 것이 아니라 보이는 것 */
function findShownPick(body: HTMLElement, selector: string, view: DOMRect): (readonly [HTMLElement, number])[] {
  for (const el of body.querySelectorAll<HTMLElement>(selector)) {
    const box = el.getBoundingClientRect();
    if (box.top >= view.bottom) break;
    if (box.height > 0 && box.top >= view.top) return [[el, box.top - view.top]];
  }
  return [];
}

/** 바꾸기 전에 - 줄 목록마다 보이는 줄의 높이와 기준 줄 */
export function readTreePins(root: HTMLElement): TreePin[] {
  const pins: TreePin[] = [];
  for (const body of root.querySelectorAll<HTMLElement>(LIST_SELECTOR)) {
    const view = body.getBoundingClientRect();
    if (view.height === 0) continue;
    const tops = new Map<HTMLElement, number>();
    const { children } = body;
    for (let at = findFirstShown(children, view.top); at < children.length; at += 1) {
      const el = children[at];
      const box = el.getBoundingClientRect();
      if (box.top >= view.bottom) break;
      if (el instanceof HTMLElement && box.height > 0) tops.set(el, box.top - view.top);
    }
    const picked = PICKED_SELECTORS.flatMap((selector) => findShownPick(body, selector, view));
    const first = [...tops].find(([el, top]) => top >= 0 && el.matches(".tree-row"));
    const anchors = [...picked, ...(first === undefined ? [] : [first]), ...tops];
    if (anchors.length > 0) pins.push({ body, anchors, tops });
  }
  return pins;
}

/** 바뀐 뒤의 그 줄 - 표 상자는 숨은 줄이 끼면 줄을 새로 그려 요소가 달라진다. 같은 줄은 data-testid(assign-line-<id>)가 같다 */
function findAgain(body: HTMLElement, el: HTMLElement): HTMLElement | null {
  if (el.isConnected) return el;
  const id = el.dataset.testid;
  return id === undefined ? null : body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

/** 바뀐 뒤(같은 커밋, 그리기 전) - 기준 줄을 재 둔 높이로 굴려 되돌리고, 보이던 줄은 옛 자리에서 새 자리로 미끄러진다.
 *  기준 줄이 빠졌으면(숨은 커서 문단 등) 남은 줄 가운데 맨 위의 것을 기준으로 한다 */
export function restoreTreePins(pins: readonly TreePin[], motion: PinMotion | null): void {
  for (const pin of pins) {
    if (!pin.body.isConnected) continue;
    let anchor: HTMLElement | null = null;
    let anchorTop = 0;
    for (const [el, top] of pin.anchors) {
      anchor = findAgain(pin.body, el);
      anchorTop = top;
      if (anchor !== null) break;
    }
    if (anchor === null) continue;
    const viewTop = pin.body.getBoundingClientRect().top;
    pin.body.scrollTop += anchor.getBoundingClientRect().top - viewTop - anchorTop;
    if (motion === null) continue;
    const height = pin.body.clientHeight;
    for (const [el, before] of pin.tops) {
      if (!el.isConnected) continue;
      const after = el.getBoundingClientRect().top - viewTop;
      if (Math.abs(after - before) < 1 || (after >= height && before >= height)) continue;
      el.animate([{ transform: `translateY(${before - after}px)` }, { transform: "none" }], { duration: motion.ms, easing: motion.easing });
    }
  }
}
