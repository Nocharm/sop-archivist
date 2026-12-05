// 배정 화면 본문의 칸 틀(배치 B, 사용자 결정 2026-12-05 D10) - [Trees] [경계 7px] [오른쪽 칸] (+ 2240px부터 설 수 있는 Preview 옆 칸 자리).
// 오른쪽 칸의 폭과 접힘은 이 브라우저의 기억(lib/assign-layout.ts)을 읽어 건다 - 화면 본문(assign-board)은 경계를 끌어도 다시 그리지 않는다.
"use client";

import type { CSSProperties, ReactNode } from "react";

import { ColumnSplitter } from "@/components/assign/column-splitter";
import { useAssignLayout } from "@/lib/assign-layout";

interface AssignColumnsProps {
  /** 찾기 줄 + As-is Tree │ 선 띠 │ To-be Tree */
  trees: ReactNode;
  /** 오른쪽 칸 */
  right: ReactNode;
  /** Preview 옆 칸(2240px부터) - 없으면 칸을 잡지 않는다 */
  side?: ReactNode;
  /** 칸들 아래에 원본 시트가 열려 있다 */
  hasSheet: boolean;
  /** 원본 시트 */
  children?: ReactNode;
}

export function AssignColumns({ trees, right, side, hasSheet, children }: AssignColumnsProps) {
  const layout = useAssignLayout();
  const isSized = layout.rightWidth !== null && !layout.rightFolded;
  return (
    <div
      className="asg-cols"
      data-folded={layout.rightFolded ? "" : undefined}
      data-sized={isSized ? "" : undefined}
      data-side={side === undefined ? undefined : ""}
      data-original={hasSheet ? "" : undefined}
      style={isSized ? ({ "--asg-right-w": `${layout.rightWidth}px` } as CSSProperties) : undefined}
    >
      {trees}
      <ColumnSplitter width={layout.rightWidth} />
      {right}
      {side}
      {children}
    </div>
  );
}
