// Tree의 그림 · 표 줄 앞 표지(사용자 요청 2026-12-06) - 누르면 Preview를 열고(닫혀 있었으면) 원본의 그 그림 · 표로 간다. 줄 자체를 누르면 열린 Preview만 그 자리로 간다(줄의 처리기).
// 아이콘만 있는 단추라 툴팁 "Show in Preview"는 Tree의 위임 툴팁(data-tip)이 띄운다. 무엇이 그림 · 표 줄인지는 서버 값(lib/preview-jump-model)이 정한다.
"use client";

import { Image as ImageIcon, Table2 } from "lucide-react";

interface JumpMarkProps {
  kind: "figure" | "table";
  label: string;
  testId: string;
  onReveal: () => void;
}

export function JumpMark({ kind, label, testId, onReveal }: JumpMarkProps) {
  const Icon = kind === "figure" ? ImageIcon : Table2;
  return (
    <button
      type="button"
      className="asg-jump"
      data-tip={label}
      aria-label={label}
      data-kind={kind}
      data-testid={testId}
      onClick={(event) => {
        // 줄의 누르기(열린 Preview만 그 자리로)와 겹치지 않게 - 표지는 Preview를 열고 간다
        event.stopPropagation();
        onReveal();
      }}
    >
      <Icon size={13} strokeWidth={1.5} aria-hidden />
    </button>
  );
}
