// 연습(/practice)을 이끄는 훅 - 녹화 재생을 끼우고, 지금 스텝이 허락한 글쇠와 누르기만 배정 화면으로 보내고, 밝힐 자리를 재고, 장면을 넘긴다.
// 막이는 useLayoutEffect로 건다: 배정 화면의 글쇠 훅들도 창 capture로 듣고(바닥 시트 · 숨은 줄) 자료도 이펙트에서 받는데, 부모의 layout 이펙트는
// 자식의 이펙트보다 먼저 돌아 막이와 재생이 늘 앞에 선다.
// 상단 막대 · 창(Modal)은 막지 않는다 - 늘 나갈 길이 있다. 비교를 보이는 글쓰기 창만 배정 화면의 것으로 다룬다(보기만 하는 스텝).
"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { setApiStandIn } from "./api";
import { findAssignKey, isTypingTarget } from "./assign-keys";
import { overrideRightFolded } from "./assign-layout";
import { placeCoach, type Box } from "./practice/place-coach";
import { createPlayer, type Recording } from "./practice/player";
import { fillTargets, SCENES, type PracticeScene, type PracticeStep } from "./practice/scenes";
import { markPracticeSeen } from "./practice-prefs";
import { overridePreviewDock } from "./preview-layout";
import { pokeAiJobs } from "./use-ai-jobs";
import { closeManualChat } from "./use-manual-chat";

export interface PracticePlace {
  scene: number;
  step: number;
  /** 배정 화면을 다시 붙인 횟수 - 건너뛰거나 새로 시작하는 장면에서 는다 */
  run: number;
}

export interface PracticeSpots {
  /** 어느 스텝을 잰 것인가 - 스텝이 막 바뀐 프레임에 앞 스텝의 자리를 밝히지 않게 */
  stepKey: string;
  /** 밝힐 자리(화면 좌표) */
  holes: readonly Box[];
  /** 할 자리가 메뉴 · 플라이아웃 · 글쓰기 창 안이다 - 막을 그 위로 올려 나머지 항목을 흐리고 할 항목만 밝힌다 */
  isOverMenu: boolean;
  coach: { left: number; top: number };
}

export interface Practice {
  scene: PracticeScene;
  step: PracticeStep;
  place: PracticePlace;
  /** 아직 재지 않았으면 null */
  spots: PracticeSpots | null;
  deskRef: RefObject<HTMLDivElement | null>;
  coachRef: RefObject<HTMLDivElement | null>;
  /** 안내의 다음 단추 */
  goNext: () => void;
  /** 이 장면이 끝난 상태로 옮기고 다음 장면을 연다 */
  skipScene: () => void;
}

const MOUSE_EVENTS = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick", "contextmenu"] as const;
/** 배정 화면이 body로 띄우는 층 - 화면 밖에 그려져도 배정 화면의 것으로 본다 */
const FLYOUT_SELECTOR = ".fly";
/** 두 Tree의 ⋯ 메뉴 · 상태 필터 ▾ 메뉴 · 결과 표의 Step 단계 창 - body에 그려진다. 누르기만 막고 글쇠(↑↓ · Esc로 닫기)는 메뉴의 것으로 둔다 */
const MENU_SELECTOR = '.menu[data-testid^="assign-menu-"], .menu[data-testid="assign-filter-menu"], [data-testid="step-window"]';

/** 글쓰기 창 - 연습은 그 안의 비교를 보이기만 한다. 쓰는 칸에 치거나 저장하면 녹화와 어긋난다 */
const TEXT_WINDOW = '[data-testid="assign-edit-texts"]';

/** 누를 자리가 이만큼(프레임) 사라져 있으면 닫힌 것으로 보고 여는 스텝으로 돌아간다 - 다시 그리는 한두 프레임은 넘긴다 */
const GONE_FRAMES = 12;
/** 밝힐 자리가 이만큼 이어서 다 보이면 굴림이 잡힌 것이다(약 반 초) */
const STEADY_FRAMES = 30;

/** 창(Modal)이 떠 있다 - 그동안의 누르기와 글쇠는 창의 것이다(표 이름 창은 배정 화면 안에 그려진다). 글쓰기 창은 아니다 */
function isModalOpen(): boolean {
  return document.querySelector(`[aria-modal="true"]:not(${TEXT_WINDOW})`) !== null;
}

/** 다음 스텝의 자리 - 장면의 마지막이면 다음 장면. 마지막 장면의 끝이면 null */
function readNext(place: PracticePlace): PracticePlace | null {
  if (place.step + 1 < SCENES[place.scene].steps.length) return { ...place, step: place.step + 1 };
  const next = SCENES[place.scene + 1];
  return next === undefined ? null : { scene: place.scene + 1, step: 0, run: place.run + (next.isFresh ? 1 : 0) };
}

/** 쓰기가 받아들여졌다 - 그 쓰기를 기다리던 스텝을 지난다(앞의 누르기 스텝을 건너 글쇠로 바로 보냈어도) */
function readAfterWrite(place: PracticePlace): PracticePlace | null {
  const { steps } = SCENES[place.scene];
  const at = steps.findIndex((step, index) => index >= place.step && step.until === "write");
  return readNext({ ...place, step: at < 0 ? place.step : at });
}

function isSameSpots(a: PracticeSpots | null, b: PracticeSpots): boolean {
  if (a === null || a.stepKey !== b.stepKey || a.isOverMenu !== b.isOverMenu || a.holes.length !== b.holes.length) return false;
  const near = (one: number, other: number) => Math.abs(one - other) < 0.5;
  return (
    near(a.coach.left, b.coach.left) && near(a.coach.top, b.coach.top) &&
    a.holes.every((hole, at) => {
      const other = b.holes[at];
      return near(hole.left, other.left) && near(hole.top, other.top) && near(hole.width, other.width) && near(hole.height, other.height);
    })
  );
}

/** 배정 화면 칸 안으로 자른 상자 - 굴려 나간 줄의 밝힘이 상단 막대를 덮지 않게. 보이지 않으면 null */
function clipBox(rect: DOMRect, view: DOMRect): Box | null {
  const left = Math.max(rect.left, view.left);
  const top = Math.max(rect.top, view.top);
  const width = Math.min(rect.right, view.right) - left;
  const height = Math.min(rect.bottom, view.bottom) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

export function usePractice(recording: Recording, onFinish: () => void, onAskQuit: () => void): Practice {
  const [player] = useState(() => createPlayer(recording));
  const [place, setPlace] = useState<PracticePlace>({ scene: 0, step: 0, run: 0 });
  const [spots, setSpots] = useState<PracticeSpots | null>(null);
  const deskRef = useRef<HTMLDivElement>(null);
  const coachRef = useRef<HTMLDivElement>(null);
  const scene = SCENES[place.scene];
  const step = scene.steps[place.step];

  const move = (next: PracticePlace | null) => {
    // 설명서에 묻기 창은 배정 화면 밖(상단 바)에 그려져 다음 장면까지 남는다 - 그 창을 보인 스텝을 떠날 때 닫는다
    if (step.closesManualChat === true) closeManualChat();
    if (next === null) onFinish();
    else setPlace(next);
  };
  const goNext = () => move(readNext(place));
  const skipScene = () => {
    player.jumpTo(scene.end);
    move(readNext({ ...place, step: scene.steps.length - 1, run: place.run + (SCENES[place.scene + 1]?.isFresh ? 0 : 1) }));
  };

  const readFocus = useEffectEvent(() => step.focus.map((selector) => fillTargets(selector, recording.targets)));
  const readSelectors = useEffectEvent(() => [...step.focus, ...(step.show ?? [])].map((selector) => fillTargets(selector, recording.targets)));

  const handleWrite = useEffectEvent(() => move(readAfterWrite(place)));

  /** 누를 수 있는 자리인가 - 줄 안의 다른 단추(⋯ · 접기 · 체크)는 아니다 */
  const canPress = useEffectEvent((target: Element): boolean =>
    step.focus.some((selector) => {
      const spot = target.closest(fillTargets(selector, recording.targets));
      const button = target.closest("button");
      return spot !== null && (button === null || button === spot || button.contains(spot));
    }),
  );

  const isBoardTarget = useEffectEvent((target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return target === document.body || deskRef.current?.contains(target) === true || target.closest(FLYOUT_SELECTOR) !== null || target.querySelector(TEXT_WINDOW) !== null || target.closest(TEXT_WINDOW) !== null;
  });

  const handleMouse = useEffectEvent((event: MouseEvent) => {
    const { target } = event;
    if (isModalOpen()) return;
    if (!(target instanceof Element) || target === document.body) return;
    if (!isBoardTarget(target) && target.closest(MENU_SELECTOR) === null) return;
    const isPlain = !event.shiftKey && !event.ctrlKey && !event.metaKey && event.button === 0;
    // 더 고르는 스텝은 Shift · Ctrl(⌘) 누르기만 - 그냥 누르면 앞서 고른 것이 풀린다
    const isAddPick = (event.shiftKey || event.ctrlKey || event.metaKey) && !event.altKey && event.button === 0;
    if ((step.isAddPick === true ? isAddPick : isPlain) && event.type !== "dblclick" && event.type !== "contextmenu" && canPress(target)) {
      if (event.type === "click" && step.until === "act") goNext();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  });

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (isModalOpen()) return;
    const block = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const { target } = event;
    if (target instanceof HTMLElement && coachRef.current?.contains(target)) {
      // Tab으로 간 안내 단추 - 그 단추만 듣고 배정 화면에는 넘기지 않는다(누르면 초점을 놓는다 - practice-coach.tsx)
      if (event.key !== "Escape") {
        event.stopImmediatePropagation();
        return;
      }
    } else if (!isBoardTarget(target)) return;
    // 밝힌 글 칸(Batch의 새 Justification)에 치는 글 - 글자가 배정 글쇠와 같아도 칸의 것이다. Esc도 칸의 것(고치기를 접으면 여는 스텝으로 돌아간다)
    if (target instanceof Element && isTypingTarget(target) && canPress(target)) return;
    // 밝히지 않은 글 칸(Enter로 넘어가 열린 결과 표의 다음 칸)에는 글자가 들어가지 않는다 - 들어가면 떠날 때 저장돼 녹화와 어긋난다
    if (isTypingTarget(target) && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      block();
      return;
    }
    // Esc는 그만두기를 묻는다 - 찾는 글을 지우는 스텝(clear_find)에서만 배정 화면의 것이다
    if (event.key === "Escape" && !step.keys.includes("clear_find")) {
      block();
      onAskQuit();
      return;
    }
    // 글쓰기 창은 보기만 - Tab과 밝힌 단추의 Enter · Space만 듣고, 글자도 저장(Ctrl+Enter)도 막는다
    if (target instanceof Element && target.closest(TEXT_WINDOW) !== null) {
      const isPress = (event.key === "Enter" || event.key === " ") && canPress(target);
      const isBrowserKey = event.key === "Tab" || /^F\d+$/.test(event.key) || ((event.ctrlKey || event.metaKey) && event.key !== "Enter" && !["v", "x", "z", "y"].includes(event.key.toLowerCase()));
      if (!isPress && !isBrowserKey) block();
      return;
    }
    const hit = findAssignKey(event);
    if (hit === null) return; // 브라우저 글쇠(새로 고침 · Tab 등)
    // 화면을 다시 붙이는 동안에는 글쇠를 받을 배정 화면이 아직 없다 - 할 자리가 보일 때부터 듣는다
    const isReady = readSelectors().some((selector) => document.querySelector(selector) !== null);
    if (isReady && step.keys.includes(hit.id)) {
      if (step.until === "act" && !event.repeat) goNext();
      return;
    }
    block();
    if (step.until === "next" && hit.id === "assign" && !event.repeat) goNext();
  });

  useLayoutEffect(() => {
    setApiStandIn(player.answer);
    pokeAiJobs(); // 상단 막대의 AI 작업 목록을 지금 연습의 빈 목록으로 - 들어오기 전 받은 실패로 다시 하기 창이 연습 위에 뜨지 않게
    markPracticeSeen(); // 주소로 바로 들어와도 Assign이 다시 권하지 않게
    // 안내는 오른쪽 칸과 한 화면의 Preview를 전제한다 - 사람이 정해 둔 배치는 저장한 채 덮기만 한다
    overrideRightFolded(false);
    overridePreviewDock("tab");
    const stopWrites = player.onWrite(() => handleWrite());
    const onMouse = (event: MouseEvent) => handleMouse(event);
    const onKey = (event: KeyboardEvent) => handleKey(event);
    for (const name of MOUSE_EVENTS) window.addEventListener(name, onMouse, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      setApiStandIn(null);
      overrideRightFolded(null);
      overridePreviewDock(null);
      stopWrites();
      for (const name of MOUSE_EVENTS) window.removeEventListener(name, onMouse, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [player]);

  // 자리 재기 - 줄이 펼쳐지고 굴러가는 동안에도 밝힘이 따라가게 프레임마다 재고, 바뀐 때만 그린다
  const stepKey = `${place.run}:${scene.id}:${place.step}`;
  const reopen = useEffectEvent(() => {
    // 플라이아웃이나 바닥 시트가 고르기 전에 닫혔다(Space를 떼거나 상단 막대를 눌러) - 그것을 연 스텝부터 다시
    if (place.step > 0 && scene.steps[place.step - 1].until === "act") setPlace({ ...place, step: place.step - 1 });
  });
  useEffect(() => {
    let frame = 0;
    let gone = 0;
    const scrolled = new Set<string>();
    const steady = new Map<string, number>();
    const measure = () => {
      frame = requestAnimationFrame(measure);
      const desk = deskRef.current;
      const coach = coachRef.current;
      if (desk === null || coach === null) return;
      const focus = readFocus();
      gone = focus.some((selector) => scrolled.has(selector)) && !focus.some((selector) => document.querySelector(selector) !== null) ? gone + 1 : 0;
      if (gone === GONE_FRAMES) reopen();
      const view = desk.getBoundingClientRect();
      const holes = readSelectors().flatMap((selector) => {
        const element = document.querySelector(selector);
        const rect = element?.getBoundingClientRect();
        if (element === null || rect === undefined || rect.width === 0 || rect.height === 0) return [];
        if (!scrolled.has(selector)) {
          scrolled.add(selector);
          element.scrollIntoView({ block: "nearest" });
        }
        // 스텝마다 처음 잠깐만 - Tree가 줄을 펼치며 제 굴림 자리를 되돌리면 화면 밖에 남는다. 자리가 잡힌 뒤의 굴림은 사람의 것이다
        const frames = steady.get(selector) ?? 0;
        if (frames < STEADY_FRAMES) {
          const isWhole = rect.top >= view.top && rect.bottom <= view.bottom;
          if (!isWhole) element.scrollIntoView({ block: "nearest" });
          steady.set(selector, isWhole || rect.height > view.height ? frames + 1 : 0);
        }
        const box = clipBox(element.getBoundingClientRect(), view);
        return box === null ? [] : [box];
      });
      const isOverMenu = focus.some((selector) => document.querySelector(selector)?.closest(`${FLYOUT_SELECTOR}, ${MENU_SELECTOR}, ${TEXT_WINDOW}`) != null);
      const next = { stepKey, holes, isOverMenu, coach: placeCoach(holes, { width: coach.offsetWidth, height: coach.offsetHeight }, view) };
      setSpots((previous) => (isSameSpots(previous, next) ? previous : next));
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [stepKey]);

  const shownSpots = spots === null || spots.stepKey === stepKey ? spots : { ...spots, holes: [] };
  return { scene, step, place, spots: shownSpots, deskRef, coachRef, goNext, skipScene };
}
