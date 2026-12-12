// 상단 바 AI 작업 단추의 떠 있는 목록 - 내용(Bundle → 요청 줄)은 ai-jobs-list.tsx.
"use client";

import type { RefObject } from "react";

import { AiJobsList } from "@/components/ai-jobs-list";
import { Menu } from "@/components/ui/menu";
import { useI18n } from "@/lib/i18n";
import type { AiJobsSnapshot } from "@/lib/use-ai-jobs";

interface AiJobsPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  snapshot: AiJobsSnapshot;
  onClose: () => void;
}

export function AiJobsPopover({ anchorRef, snapshot, onClose }: AiJobsPopoverProps) {
  const { t } = useI18n();
  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId="ai-jobs-popover" align="end" label={t("aiJobs.title")}>
      <AiJobsList snapshot={snapshot} onClose={onClose} />
    </Menu>
  );
}
