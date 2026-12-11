// 꼬리표 "새로 더함" · "뺌" - To-be에만 있는 문단을 어떻게 정했는지. To-be Tree의 줄과 New 탭의 카드가 함께 쓴다.
"use client";

import { CircleOff, SquarePlus } from "lucide-react";

import type { ToBeOnlyMark } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";

export function NewMark({ mark, testId }: { mark: ToBeOnlyMark; testId?: string }) {
  const { t } = useI18n();
  const Icon = mark === "added" ? SquarePlus : CircleOff;
  return (
    <span className="asg-new-tag" data-mark={mark} data-tip={t(`assign.new.mark.${mark}Tip`)} data-testid={testId}>
      <Icon size={12} strokeWidth={1.75} aria-hidden />
      <span data-clip>{t(`assign.new.mark.${mark}`)}</span>
    </span>
  );
}
