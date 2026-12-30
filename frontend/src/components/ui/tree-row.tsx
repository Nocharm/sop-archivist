// Tree 줄 부품 - As-is Tree(문서 → 묶음)와 To-be Tree(문서 → 섹션)가 같은 칸 순서로 그린다: [들여쓰기][펼침 16][번호][글 2줄까지][오른쪽], ⋯가 뜰 때만 칩이 비킨다.
// 설계 docs/design/2026-12-05-v2-ui-base.html 층 2(D3~D6 · D9 · D10). 높이 · 들여쓰기 · 호버 바탕은 토큰(--row · --ind · --row-hover), 글 줄 수(2L / 1L)는
// <html data-tree-lines>가 정해(lib/ui-prefs.ts) 줄은 상태를 들지 않는다 - 수천 줄에서도 줄 하나는 div 하나와 칸 다섯이다. 모양은 styles/tree-row.css.
"use client";

import { useState, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type MouseEvent, type ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { MarkPiece } from "@/lib/tree-search";
import { setUiPref, useUiPref } from "@/lib/use-ui-pref";

type DataAttrs = { [key: `data-${string}`]: string | number | undefined };

interface TreeRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "children">, DataAttrs {
  /** 문서 안 깊이(0부터) - 깊이마다 --ind */
  depth: number;
  /** 펼침 칸 - TreeToggle 또는 TreeDot */
  toggle: ReactNode;
  number: ReactNode;
  text: ReactNode;
  /** 글 전체 - 2L · 1L로 잘렸을 때만 호버 · 포커스 툴팁으로 보인다(감싼 Tree의 useDelegatedTip, data-tip-clip) */
  fullText?: string;
  /** 오른쪽 - As-is는 상태 칩, To-be는 받은 수 */
  right?: ReactNode;
  /** ⋯ - 칸 없이 오른쪽 끝에 뜨는 단추(.tree-menu), 올려 잠깐 머물거나 포커스일 때만 - 그때 칩이 왼쪽으로 미끄러져 비킨다 */
  more?: ReactNode;
  /** 여럿 고름 덩어리의 첫 줄에만 - 테두리 왼쪽 위에 얹는 수 뱃지("5 paragraphs", 칸을 차지하지 않는다) */
  badge?: string;
}

export function TreeRow({ depth, toggle, number, text, fullText, right, more, badge, className, style, ...rest }: TreeRowProps) {
  return (
    <div {...rest} className={className ? `tree-row ${className}` : "tree-row"} style={{ ...style, "--d": depth } as CSSProperties}>
      <span aria-hidden />
      {badge ? <span className="tree-sel-badge">{badge}</span> : null}
      <span className="tree-tog">{toggle}</span>
      <span className="tree-no">{number}</span>
      <span className="tree-tx" data-tip={fullText || undefined} data-tip-clip={fullText ? "" : undefined}>
        {text}
      </span>
      <span className="tree-rt">{right}</span>
      {more ? <span className="tree-more">{more}</span> : null}
    </div>
  );
}

function Chevron() {
  return (
    <svg className="tree-chev" viewBox="0 0 10 10" aria-hidden>
      <path d="M3.5 2 6.5 5 3.5 8" />
    </svg>
  );
}

interface TreeToggleProps {
  /** fold = 아래 마디 접기, lines = 그 줄의 글 펼치기 - 둘 다 쉐브론(사용자 요청 2026-12-10: 펼칠 것이 있으면 제목처럼). 펼칠 것이 없는 줄은 TreeDot */
  kind: "fold" | "lines";
  isOpen: boolean;
  label: string;
  testId: string;
  onToggle: () => void;
}

/** 펼침 칸의 단추 - 줄을 누른 것(고르기)으로 번지지 않는다. 두 번 누르기도 줄에 닿지 않는다 */
export function TreeToggle({ kind, isOpen, label, testId, onToggle }: TreeToggleProps) {
  return (
    <button
      type="button"
      className="tree-tg"
      data-kind={kind}
      data-open={isOpen ? "" : undefined}
      aria-expanded={isOpen}
      aria-label={label}
      data-tip={label}
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Chevron />
    </button>
  );
}

/** 단추가 아닌 쉐브론 - 줄 전체가 단추인 곳(To-be 문서 머리) */
export function TreeChevron({ isOpen }: { isOpen: boolean }) {
  return (
    <span className="tree-tg" data-kind="fold" data-open={isOpen ? "" : undefined} aria-hidden>
      <Chevron />
    </span>
  );
}

/** 펼칠 것이 없는 줄의 점 */
export function TreeDot() {
  return <i className="tree-dot" aria-hidden />;
}

/** 문서 사이 10px 띠 - 첫 문서 앞에는 두지 않는다 */
export function TreeGap() {
  return <div className="tree-gap" aria-hidden />;
}

/** 그리지 않은 구간의 빈 칸 - 줄 수만큼 높이만 잡는다(lib/use-row-window.ts가 data-space-from · to로 읽는다). marks는 그 안 줄의 자리 표지(선의 끝 · 호버로 짚힌 줄) */
export function TreeSpace({ from, to, rowHeight, marks }: { from: number; to: number; rowHeight: number; marks: readonly { row: number; key: string; isLinked: boolean }[] }) {
  return (
    <div className="tree-space" aria-hidden data-space-from={from} data-space-to={to} style={{ height: (to - from) * rowHeight, backgroundSize: `100% ${rowHeight}px` }}>
      {marks.map((mark) => (
        <i key={mark.key} className="tree-space-mark" data-space-mark={mark.key} data-linked={mark.isLinked ? "" : undefined} style={{ top: (mark.row - from) * rowHeight, height: rowHeight }} />
      ))}
    </div>
  );
}

interface TreeDocHeadProps extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "title">, DataAttrs {
  /** 있으면 머리 전체를 누르는 접기 단추(To-be) - 펼침 · 번호 · 제목 · 오른쪽을 이 단추 안에 그리고 ⋯(more)는 단추의 형제로 둔다(단추 안에
   * 단추를 두지 않는다 - 글쇠는 기본 단추 그대로라 배정 화면의 Enter · Space 규칙(hasKeyboardFocus)을 따른다). 없으면 펼침 칸에 단추를 둔다(As-is) */
  button?: ButtonHTMLAttributes<HTMLButtonElement> & DataAttrs;
  toggle: ReactNode;
  number: ReactNode;
  title: ReactNode;
  right?: ReactNode;
  more?: ReactNode;
}

/** 문서 머리 32px - 위에 붙어 다닌다 */
export function TreeDocHead({ button, toggle, number, title, right, more, className, ...rest }: TreeDocHeadProps) {
  const head = (
    <>
      <span className="tree-tog">{toggle}</span>
      <span className="tree-no">{number}</span>
      <span className="tree-doc-title">{title}</span>
      <span className="tree-doc-right">{right}</span>
    </>
  );
  return (
    <div {...rest} className={className ? `tree-doc ${className}` : "tree-doc"} data-hit={button === undefined ? undefined : ""}>
      {button === undefined ? (
        head
      ) : (
        <button type="button" {...button} className="tree-doc-hit">
          {head}
        </button>
      )}
      <span className="tree-more">{more}</span>
    </div>
  );
}

/** 판 머리 - 이름(As-is Tree · To-be Tree, 화면 언어와 상관없이) · 수 · 도구. shortMeta가 있으면 좁은 창(1280 아래, lib/width-stage.ts)에서 그 짧은 꼴을 보인다(CSS @media) */
export function TreePanelHead({ title, meta, shortMeta, tools, extra }: { title: string; meta: string; shortMeta?: string; tools?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="tree-head">
      <h2 className="tree-title">{title}</h2>
      {/* 제목 바로 뒤의 도구(As-is Tree의 진행 막대 · 거름) - 그때 부르는 쪽은 수 글(meta)을 빈 글로 넘긴다 */}
      {extra}
      {meta === "" ? null : shortMeta === undefined ? (
        <span className="tree-meta">{meta}</span>
      ) : (
        <span className="tree-meta">
          <span className="tree-meta-long">{meta}</span>
          <span className="tree-meta-short" data-tip={meta}>
            {shortMeta}
          </span>
        </span>
      )}
      <span className="flex-1" />
      {tools}
    </div>
  );
}

/** 2L / 1L - 줄 글을 두 줄까지 또는 한 줄로. 두 Tree가 함께 바뀌고 브라우저에 남는다(D5) */
export function TreeLinesSwitch({ testId }: { testId: string }) {
  const { t } = useI18n();
  const lines = useUiPref("treeLines");
  const label = t(lines === "2" ? "tree.lines.toOne" : "tree.lines.toTwo");
  return (
    <Tooltip label={label} align="end">
      <button type="button" className="tree-lines" aria-label={label} aria-pressed={lines === "1"} data-testid={testId} onClick={() => setUiPref("treeLines", lines === "2" ? "1" : "2")}>
        {lines}L
      </button>
    </Tooltip>
  );
}

/** 머리(번호 · 글)에는 없고 숨은 글(줄 글 · 첫 줄)에서만 맞은 줄의 흐린 표식 - 칠 없이 남은 줄이 왜 남았는지 */
export function TreeInText({ label, tip, testId }: { label: string; tip: string; testId: string }) {
  return (
    <span className="tree-intext" data-tip={tip} data-testid={testId}>
      {label}
    </span>
  );
}

/** Similar로 걸린 줄의 맨 앞 표지 ≈(사용자 결정 2026-12-06) - 글자 그대로가 아니라 거의 같은 뜻으로 걸렸다. 아이콘이라 호버 · 포커스에 툴팁(감싼 Tree의 useDelegatedTip) */
export function TreeSimilar({ testId }: { testId: string }) {
  const { t } = useI18n();
  return (
    <span className="tree-similar" role="img" aria-label={t("tree.similar")} data-tip={t("tree.similar.tip")} data-testid={testId}>
      ≈
    </span>
  );
}

/** Meaning으로 걸린 줄의 맨 앞 표지 ✦(2026-12-11) - 낱말은 달라도 뜻이 가깝다. 칠할 글자가 없어 이 표지가 왜 남았는지를 알린다 */
export function TreeMeaning({ testId }: { testId: string }) {
  const { t } = useI18n();
  return (
    <span className="tree-similar" data-kind="meaning" role="img" aria-label={t("tree.meaning")} data-tip={t("tree.meaning.tip")} data-testid={testId}>
      ✦
    </span>
  );
}

/** 찾은 글의 칠(D14) - Exact는 진한 형광, In order는 옅은 형광, Similar는 더 옅은 형광, 밑줄 없음. 조각은 lib/tree-search.ts markSearchFields가 원래 글자 그대로 나눈다 */
export function TreeMarks({ pieces }: { pieces: readonly MarkPiece[] }) {
  return pieces.map((piece, at) =>
    piece.mark === null ? (
      piece.text
    ) : (
      <mark key={at} className="tree-mark" data-kind={piece.mark}>
        {piece.text}
      </mark>
    ),
  );
}

/** 저절로 연 줄 내용의 끝 "+ n more · show all" - 고르면 열리는 내용은 앞 줄만 그린다(lib/lines-open.ts AUTO_OPEN_LINES), 누르면 모두(사람이 연 것이 된다) */
export function TreeLinesMore({ count, testId, onOpen }: { count: number; testId: string; onOpen: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="tree-lines-more" data-testid={testId} data-count={count} onClick={onOpen}>
      {t("tree.lines.more", { n: count })}
    </button>
  );
}

interface TreeSkipProps {
  /** 펼친 자리의 머리 "⋯ n unhidden"인가 - 두 번 누르면 다시 숨긴다 */
  isOpened?: boolean;
  /** 빠진 첫 줄의 깊이 */
  depth: number;
  /** 빠진 줄 수 */
  count: number;
  /** 빠진 줄 가운데 호버로 짚힌 것이 있다(호버 연결 - 선 끝과 같은 자리) */
  isLinked?: boolean;
  /** 숨은 줄 미리 보기(맡겨 두는 툴팁 data-tip, 머물 때만 뜬다) - 감싼 영역이 useDelegatedTip을 펼쳐 둘 때만 뜬다 */
  tip?: string;
  testId: string;
  /** 두 번 눌렀다(글쇠는 한 번) - 펼치거나 다시 숨긴다 */
  onToggle: () => void;
}

/**
 * 두 번 눌러 펼치고 다시 숨기는 줄(사용자 요청 2026-12-30) - 한 번 누르면 마우스가 벗어날 때까지 줄 안에 안내만, 글쇠(누르기의 detail이 0)는 한 번에.
 * 누르면 판이 포커스를 Tree로 옮기니 포커스로 안내를 끄지 않는다. 줄을 따로 끼우면 아래가 밀려 둘째 누르기가 옆 줄에 떨어진다
 */
export function useTwicePress(isOpened: boolean, onToggle: () => void): { hint: ReactNode; pressProps: Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "onDoubleClick" | "onPointerLeave"> } {
  const { t } = useI18n();
  const [isHinted, setIsHinted] = useState(false);
  const toggle = () => {
    setIsHinted(false);
    onToggle();
  };
  return {
    hint: isHinted ? (
      <span className="asg-again" data-testid="tree-skip-hint">
        {t(isOpened ? "tree.skip.hint.close" : "tree.skip.hint.open")}
      </span>
    ) : null,
    pressProps: { onClick: (event) => (event.detail === 0 ? toggle() : setIsHinted(true)), onDoubleClick: toggle, onPointerLeave: () => setIsHinted(false) },
  };
}

/**
 * 거름 보기(D15)에서 이어서 빠진 줄 - 더 낮은 톤의 얇은 한 줄 "⋯ n hidden". 두 번 누르면 그 자리만 펼치고 이 줄은 "⋯ n unhidden"이 된다(useTwicePress)
 */
export function TreeSkip({ isOpened = false, depth, count, isLinked = false, tip, testId, onToggle }: TreeSkipProps) {
  const { t } = useI18n();
  const { hint, pressProps } = useTwicePress(isOpened, onToggle);
  const label = t(isOpened ? "tree.skip.opened" : "tree.skip", { n: count });
  return (
    <button type="button" className="tree-skip" style={{ "--d": depth } as CSSProperties} aria-label={`${label} · ${t(isOpened ? "tree.skip.close" : "tree.skip.open")}`} data-testid={testId} data-count={count} data-linked={isLinked ? "" : undefined} data-tip={tip} data-tip-delay={tip === undefined ? undefined : "slow"} data-tip-rows={tip === undefined ? undefined : ""} {...pressProps}>
      <span aria-hidden />
      <span className="tree-skip-tx">
        {label}
        {hint}
      </span>
    </button>
  );
}
