// 숨은 문단이 빠진 틈을 한 번 빛낸다 - 원본 종이에서 숨은 곳을 눌렀을 때 Tree로 치면 어디쯤인지(사용자 요청 2026-12-11).
// 틈은 tree-model findHiddenSeam이 고르고, 여기는 이웃 줄을 화면 안으로 굴려 그 가장자리에 CSS 애니메이션(data-seam, styles/assign.css)을 걸었다 뗀다.
import type { HiddenSeam } from "./tree-model";

/** 아래 가장자리는 펼친 줄이 있으면 그 줄 상자의 끝이다 */
function findSeamElement(seam: HiddenSeam): HTMLElement | null {
  if (seam.type === "document") return document.querySelector(`[data-testid="assign-doc-${seam.id}"]`);
  const row = `[data-testid="assign-para-${seam.id}"]`;
  const lines = seam.edge === "after" ? document.querySelector<HTMLElement>(`[data-testid="assign-para-${seam.id}-lines"]`) : null;
  return lines ?? document.querySelector(row);
}

export function flashSeam(seam: HiddenSeam): void {
  const element = findSeamElement(seam);
  if (element === null) return;
  element.removeAttribute("data-seam");
  void element.offsetWidth; // 같은 틈을 다시 눌러도 처음부터 빛나게
  element.setAttribute("data-seam", seam.edge);
  const isReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  element.scrollIntoView({ block: "nearest", behavior: isReduced ? "auto" : "smooth" });
  const handleEnd = (event: AnimationEvent) => {
    if (event.target !== element || !event.animationName.startsWith("asg-seam")) return;
    element.removeAttribute("data-seam");
    element.removeEventListener("animationend", handleEnd);
  };
  element.addEventListener("animationend", handleEnd);
}
