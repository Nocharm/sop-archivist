// Tree 줄 부품 - As-is Tree(문서 → 묶음)와 To-be Tree(문서 → 섹션)가 같은 칸 순서로 그린다: [들여쓰기][펼침 16][번호][글 2줄까지][오른쪽][⋯ 18].
// 설계 docs/design/2026-12-05-v2-ui-base.html 층 2(D3~D6 · D9 · D10). 높이 · 들여쓰기 · 호버 바탕은 토큰(--row · --ind · --row-hover), 글 줄 수(2L / 1L)는
// <html data-tree-lines>가 정해(lib/ui-prefs.ts) 줄은 상태를 들지 않는다 - 수천 줄에서도 줄 하나는 div 하나와 칸 여섯이다. 모양은 styles/tree-row.css.
"use client";

import { createElement, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { setUiPref, useUiPref } from "@/lib/use-ui-pref";

type DataAttrs = { [key: `data-${string}`]: string | number | undefined };

interface TreeRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "children">, DataAttrs {
  /** 문서 안 깊이(0부터) - 깊이마다 --ind */
  depth: number;
  /** 펼침 칸 - TreeToggle 또는 TreeDot */
  toggle: ReactNode;
  number: ReactNode;
  text: ReactNode;
  /** 오른쪽 - As-is는 상태 칩, To-be는 받은 수 */
  right?: ReactNode;
  /** ⋯ 칸 - 줄에 올리거나 포커스일 때만 보이는 단추(.tree-menu) */
  more?: ReactNode;
}

export function TreeRow({ depth, toggle, number, text, right, more, className, style, ...rest }: TreeRowProps) {
  return (
    <div {...rest} className={className ? `tree-row ${className}` : "tree-row"} style={{ ...style, "--d": depth } as CSSProperties}>
      <span aria-hidden />
      <span className="tree-tog">{toggle}</span>
      <span className="tree-no">{number}</span>
      <span className="tree-tx">{text}</span>
      <span className="tree-rt">{right}</span>
      <span className="tree-more">{more}</span>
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
  /** fold = 아래 마디 접기(늘 쉐브론), lines = 그 줄의 글 펼치기(닫히면 점, 펼친 동안만 열린 쉐브론) */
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
      {kind === "lines" && !isOpen ? <i className="tree-dot" /> : <Chevron />}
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

interface TreeDocHeadProps extends Omit<HTMLAttributes<HTMLElement>, "children" | "title">, DataAttrs {
  /** button이면 머리 전체가 접기 단추(To-be), div면 안에 단추를 둔다(As-is - 메뉴가 함께 있다) */
  as?: "div" | "button";
  toggle: ReactNode;
  number: ReactNode;
  title: ReactNode;
  right?: ReactNode;
  more?: ReactNode;
}

/** 문서 머리 32px - 위에 붙어 다닌다 */
export function TreeDocHead({ as = "div", toggle, number, title, right, more, className, ...rest }: TreeDocHeadProps) {
  return createElement(
    as,
    { ...rest, ...(as === "button" ? { type: "button" } : {}), className: className ? `tree-doc ${className}` : "tree-doc" },
    <span className="tree-tog">{toggle}</span>,
    <span className="tree-no">{number}</span>,
    <span className="tree-doc-title">{title}</span>,
    <span className="tree-doc-right">{right}</span>,
    <span className="tree-more">{more}</span>,
  );
}

/** 판 머리 - 이름(As-is Tree · To-be Tree, 화면 언어와 상관없이) · 수 · 도구 */
export function TreePanelHead({ title, meta, tools }: { title: string; meta: string; tools?: ReactNode }) {
  return (
    <div className="tree-head">
      <h2 className="tree-title">{title}</h2>
      <span className="tree-meta">{meta}</span>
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
