// 배정 상태 칩 - 묶음 · 줄 · 문서 줄 · Send 탭 · 도움말이 같이 쓴다. 무엇을 보일지(색 · 글 · 물려받음 · 기다림 · 차례)는 lib/assign-model.ts가 서버 풀이에서 정하고, 여기는 그리기만 한다.
// 칩 글은 화면 언어와 상관없이 영어(D7). 줄에 칩이 여럿이면 첫 칩(CHIP_ORDER 차례) 하나와 +n - +n에 올리거나 누르거나 포커스가 가면 칩 전부와 할 일이 팝오버로 뜬다(D8).
// Target removed 칩은 서버가 보낸 까닭(어느 문서를 언제 누가 지웠나, D25)을, No justification · Split · Deleted 같은 칩은 할 일을(hv7), 보낸 곳 칩은 온 경로를(hv3)
// `data-tip`에 싣는다 - 감싼 Tree의 useDelegatedTip이 띄운다. 태그 설명은 화면 언어와 상관없이 영어(D7). 보낸 곳 칩은 `data-hv`로 Tree의 그 섹션을 짚는다(호버 연결).
// 팝오버는 열 때만 그리고, 칩 묶음 왼쪽에 펼쳐 아래 줄의 칩 · +n 열을 덮지 않는다.
"use client";

import { ArrowRight, CornerDownRight } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { formatFollowTip, shortenChipLabel, type Chip, type ChipTone, type TodoTone } from "@/lib/assign-model";
import type { TFunc } from "@/lib/api-errors";
import { hasKeyboardFocus } from "@/lib/assign-keys";
import { formatKst } from "@/lib/datetime";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useDismiss } from "@/lib/use-dismiss";

const TONE_LABEL: Partial<Record<ChipTone, string>> = {
  unassigned: "assign.chip.unassigned",
  deleted: "assign.chip.deleted",
  split: "assign.chip.split",
  partial: "assign.chip.partial",
  empty: "assign.chip.empty",
  noSummary: "assign.chip.noSummary",
  noJustification: "assign.chip.noJustification",
  targetRemoved: "assign.chip.targetRemoved",
  recheck: "assign.chip.recheck",
};

/** 보낸 곳 칩의 호버 연결 - 짚을 섹션(`n:3,4`)과 온 경로 툴팁(lib/hover-links.ts formatNodePaths) */
export interface NodeHover {
  hv: string;
  tip: string;
}

/** 할 일을 툴팁으로 싣는 칩(hv7) - 보낸 곳(node)은 경로를, 미배정은 줄에 그리지 않는다(D7) */
const TIP_TONES: ReadonlySet<ChipTone> = new Set<ChipTone>(["targetRemoved", "recheck", "noSummary", "noJustification", "split", "partial", "deleted", "empty"]);

/** 칩의 툴팁 - 보낸 곳은 온 경로(없으면 띄우지 않는다), 나머지는 할 일 */
function readChipTip(chip: Chip, t: TFunc, nodeHover: NodeHover | undefined): string | undefined {
  if (chip.tone === "node") return nodeHover?.tip;
  return chip.removal !== undefined || TIP_TONES.has(chip.tone) ? formatChipTip(chip, t) : undefined;
}

interface StatusChipProps {
  chip: Chip;
  testId: string;
  t: TFunc;
  /** 줄의 칩 전부(공백으로 이음) - 첫 칩에만 단다. 스모크 · 시험이 첫 칩이 아닌 칩(+n 뒤)까지 읽는다(D8) */
  tones?: string;
  /** 줄의 칩 가운데 답을 기다리는 것이 있다 - 첫 칩이 그 칩이 아니어도 */
  isRowPending?: boolean;
  /** 할 일 · 까닭 · 경로를 `data-tip`으로 - 팝오버 줄처럼 옆에 같은 글을 이미 적었으면 끈다 */
  withTip?: boolean;
  /** 보낸 곳 칩의 짚기와 경로(hv3) - 칩이 node일 때만 쓴다 */
  nodeHover?: NodeHover;
  /** 묶음 안 줄의 칩 - 마지막 마디 라벨만 보이고, 물려받음은 글 대신 작은 아이콘(툴팁에 경로) */
  isCompact?: boolean;
}

/** 칩 안 점의 할 일 글 - 빈 칸마다 한 문장(태그 설명은 화면 언어와 상관없이 영어, D7) */
export function formatTodoTip(todos: readonly TodoTone[], t: TFunc): string {
  return todos.map((tone) => t(`assign.chip.tip.${tone}`)).join(" ");
}

/** 칩의 할 일 글 - Target removed는 서버가 보낸 까닭(어느 문서를 언제 누가 지웠나)으로. 태그 설명은 화면 언어와 상관없이 영어(D7) */
export function formatChipTip(chip: Chip, t: TFunc): string {
  if (chip.removal !== undefined) {
    return t("assign.chip.tip.targetRemovedBy", { doc: chip.removal.document_name, at: formatKst(chip.removal.at), actor: chip.removal.actor });
  }
  if (chip.recheck !== undefined) return t("assign.chip.tip.recheckBy", { doc: chip.recheck.document_name, at: formatKst(chip.recheck.at), actor: chip.recheck.actor });
  return t(`assign.chip.tip.${chip.tone}`);
}

export function StatusChip({ chip, testId, t, tones, isRowPending = false, withTip = true, nodeHover, isCompact = false }: StatusChipProps) {
  const labelKey = TONE_LABEL[chip.tone];
  const followTip = isCompact && chip.inherited !== null ? formatFollowTip(chip, t) : undefined;
  const text = labelKey ? t(labelKey) : isCompact ? shortenChipLabel(chip.label) : chip.label;
  return (
    <span
      className="asg-chip"
      data-testid={testId}
      data-tone={chip.tone}
      data-tip={withTip ? (followTip ?? readChipTip(chip, t, nodeHover)) : undefined}
      data-hv={chip.tone === "node" ? nodeHover?.hv : undefined}
      data-tones={tones}
      data-inherited={chip.inherited ?? undefined}
      data-pending={chip.isPending || isRowPending ? "" : undefined}
    >
      {chip.tone === "node" && <ArrowRight size={11} strokeWidth={1.5} className="asg-chip-arrow" aria-hidden />}
      <span className="asg-chip-text">{text}</span>
      {chip.more > 0 && <span className="tabular-nums">+{chip.more}</span>}
      {chip.todos !== undefined && chip.todos.length > 0 && (
        // 보낸 행의 빈 칸 - 칩 따로가 아니라 점 하나(사용자 결정 2026-12-11 - No justification 칩이 거의 모든 줄에 깔려 보낸 곳을 +1 뒤로 숨겼다)
        <span className="asg-chip-todo" role="img" aria-label={formatTodoTip(chip.todos, t)} data-tip={withTip ? formatTodoTip(chip.todos, t) : undefined} data-todo={chip.todos.join(" ")} data-testid={`${testId}-todo`} />
      )}
      {chip.inherited !== null && (isCompact ? (
        <CornerDownRight size={11} strokeWidth={1.5} className="asg-chip-follow" data-testid={`${testId}-follow`} aria-label={followTip} />
      ) : (
        <span className="asg-chip-from">{t(`assign.chip.from.${chip.inherited}`)}</span>
      ))}
    </span>
  );
}

/**
 * 줄 하나의 칩들(이미 D8 차례) - 첫 칩은 testId 그대로(줄의 칩 전부와 칩 안 점의 할 일을 data-tones로), 나머지는 +n(`<testId>-more`) 뒤의 팝오버(`<testId>-pop`).
 * 칩이 없으면(미배정, D7) 아무것도 그리지 않는다. 열림 상태는 칩이 여럿인 줄에만 생긴다(ChipGroup)
 */
export function StatusChips({ chips, testId, t, nodeHover }: { chips: readonly Chip[]; testId: string; t: TFunc; nodeHover?: NodeHover }) {
  const first = chips[0];
  if (first === undefined) return null;
  const head = <StatusChip chip={first} testId={testId} t={t} tones={chips.flatMap((chip) => [chip.tone, ...(chip.todos ?? [])]).join(" ")} isRowPending={chips.some((chip) => chip.isPending)} nodeHover={nodeHover} />;
  if (chips.length === 1) return <span className="asg-chips">{head}</span>;
  return <ChipGroup chips={chips} testId={testId} t={t} head={head} nodeHover={nodeHover} />;
}

/** 올려서 연 팝오버가 +n과 팝오버를 둘 다 떠난 뒤 닫히기까지(ms) - 칩 사이 틈을 지나는 손을 봐준다. 늘리면 아래 줄의 +n을 훑을 때 앞 팝오버가 오래 남는다 */
export const CHIP_POP_CLOSE_MS = 120;
/** 팝오버가 좁아져도 이 폭(px) 아래로는 줄이지 않는다 - 칩 한 개와 할 일 한 줄이 읽히는 폭 */
const POP_MIN_WIDTH = 180;

type Hover = "in" | "out" | null;

/**
 * 칩 묶음과 +n 팝오버. 팝오버는 칩 묶음 왼쪽에 줄 위쪽을 맞춰 펼친다 - 아래 줄의 칩 · +n 열을 덮지 않아 +n을 위아래로 훑을 수 있다.
 * +n에 올려 연 것은 칩 묶음(팝오버 포함)을 떠나고 CHIP_POP_CLOSE_MS 뒤 닫히고, 누르거나 키보드로 연 것은 바깥 누르기 · Esc까지 남는다.
 * 팝오버는 열 때만 그린다(긴 문서의 줄마다 붙지 않게)
 */
function ChipGroup({ chips, testId, t, head, nodeHover }: { chips: readonly Chip[]; testId: string; t: TFunc; head: ReactNode; nodeHover: NodeHover | undefined }) {
  const [hover, setHover] = useState<Hover>(null);
  const [isPinned, setPinned] = useState(false);
  const [isFocused, setFocused] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const isGraceOver = useDelayedFlag(hover === "out", CHIP_POP_CLOSE_MS);
  const isOpen = isPinned || isFocused || hover === "in" || (hover === "out" && !isGraceOver);
  const close = () => {
    setPinned(false);
    setFocused(false);
    setHover(null);
  };
  useDismiss(ref, isPinned, close);
  const nMore = chips.length - 1;
  return (
    <span
      ref={ref}
      className="asg-chips"
      data-multi=""
      // 여유 안에 돌아오면(팝오버로 건너가는 손) 그대로 연다. 여유가 지난 뒤에는 +n에 올려야 다시 연다
      onPointerEnter={() => setHover((prev) => (prev === "out" && !isGraceOver ? "in" : prev))}
      onPointerLeave={() => setHover((prev) => (prev === "in" ? "out" : prev))}
    >
      {head}
      <button
        type="button"
        className="asg-chip-more"
        aria-expanded={isOpen}
        aria-label={t("assign.chip.more", { n: nMore })}
        data-testid={`${testId}-more`}
        onPointerEnter={() => setHover("in")}
        // 줄을 누른 것(고르기)으로 번지지 않는다 - 칩을 읽으려고 누른 것이다
        onClick={(event) => {
          event.stopPropagation();
          setPinned(true);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        onFocus={(event) => {
          if (hasKeyboardFocus(event.currentTarget)) setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && isOpen) {
            event.stopPropagation();
            close();
          }
        }}
      >
        +{nMore}
      </button>
      {isOpen && (
        <span ref={fitChipPop} className="asg-chip-pop" role="tooltip" data-testid={`${testId}-pop`} onClick={(event) => event.stopPropagation()}>
          {chips.map((chip, index) => (
            <span key={`${chip.tone}-${index}`} className="asg-chip-pop-row">
              <StatusChip chip={chip} testId={`${testId}-pop-${index}`} t={t} withTip={false} nodeHover={nodeHover} />
              <span>
                {chip.tone === "node" && nodeHover !== undefined ? nodeHover.tip : formatChipTip(chip, t)}
                {chip.todos !== undefined && chip.todos.length > 0 && ` ${formatTodoTip(chip.todos, t)}`}
              </span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** 그려진 팝오버를 잘리는 칸(굴리는 칸) 안으로 - 맨 아래 줄 근처면 위로 펼치고, 왼쪽 자리가 모자라면 폭을 줄인다. 그린 직후 한 번 잰다(ref 콜백) */
function fitChipPop(pop: HTMLElement | null) {
  if (pop === null) return;
  const box = findClipBox(pop);
  const anchor = pop.parentElement?.getBoundingClientRect();
  if (anchor === undefined) return;
  const room = anchor.left - box.left - 12;
  if (room < pop.offsetWidth) pop.style.width = `${Math.max(room, POP_MIN_WIDTH)}px`;
  if (pop.getBoundingClientRect().bottom > box.bottom - 4 && anchor.bottom - pop.offsetHeight > box.top) pop.dataset.up = "";
}

/** 팝오버를 자를 가장 가까운 굴리는 조상의 상자 - 없으면 창 */
function findClipBox(element: HTMLElement): { top: number; bottom: number; left: number } {
  for (let up = element.parentElement; up !== null; up = up.parentElement) {
    const style = getComputedStyle(up);
    if (style.overflowY !== "visible" || style.overflowX !== "visible") return up.getBoundingClientRect();
  }
  return { top: 0, bottom: window.innerHeight, left: 0 };
}
