// 두 글 칸(Change summary · Justification)의 단추 셋 - Pick list · Write · Compare. 인스펙터의 카드와 결과 표가 같은 아이콘 · 차례 · 자리로 쓴다(사용자 결정 2026-12-30):
// 글이 있으면 올렸을 때 오른쪽 위에, 빈 칸이면 가운데에. 카드는 글쇠를 함께 적는다. 자리 · 보이고 숨는 것은 각 화면의 CSS가 정한다.
"use client";

import { Columns2, ListChecks, PenLine } from "lucide-react";

import { useI18n } from "@/lib/i18n";

export type TextTool = "list" | "write" | "compare";

const ICONS = { list: ListChecks, write: PenLine, compare: Columns2 } as const;
const LABELS = { list: "assign.card.pickList", write: "export.edit.write", compare: "assign.compare.open" } as const;

interface TextToolsProps {
  /** 어느 칸인가 - 읽어 주는 이름에 붙는다 */
  field: string;
  isEmpty: boolean;
  tools: readonly TextTool[];
  keys?: Partial<Record<TextTool, string>>;
  testIds: Record<TextTool, string>;
  /** 플라이아웃이 붙을 자리(data-fly) */
  anchors?: Partial<Record<TextTool, string>>;
  isListOpen?: boolean;
  onTool: (tool: TextTool) => void;
}

export function TextTools({ field, isEmpty, tools, keys = {}, testIds, anchors = {}, isListOpen, onTool }: TextToolsProps) {
  const { t } = useI18n();
  return (
    // 누르는 순간 포커스가 옮겨 가면 쓰던 칸이 닫히며 행 높이가 바뀌어, 단추가 포인터 밑에서 빠져나간다 - 닫는 것은 click에서(use-sheet-writer.tsx onOpen)
    <span className="sv-tools" data-mid={isEmpty ? "" : undefined} onMouseDown={(event) => event.preventDefault()}>
      {tools.map((tool) => {
        const Icon = ICONS[tool];
        const label = t(LABELS[tool]);
        const isWide = isEmpty && tool === "write"; // 빈 칸에서 먼저 할 일 - 이름까지
        return (
          <button
            key={tool}
            type="button"
            className="sv-tool"
            data-wide={isWide ? "" : undefined}
            data-key={keys[tool] === undefined ? undefined : ""}
            data-tip={isWide ? undefined : label}
            aria-label={`${label} - ${field}`}
            aria-haspopup={tool === "write" ? undefined : "dialog"}
            aria-expanded={tool === "list" ? isListOpen : undefined}
            data-fly={anchors[tool]}
            data-testid={testIds[tool]}
            onClick={() => onTool(tool)}
          >
            <Icon size={12} strokeWidth={1.75} aria-hidden />
            {isWide && label}
            {keys[tool] !== undefined && <kbd>{keys[tool]}</kbd>}
          </button>
        );
      })}
    </span>
  );
}
