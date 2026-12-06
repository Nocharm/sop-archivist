// 작은 표시 한 벌 - 묶음 역할 태그와 배치 결과 알약. 색은 CSS가 정한다.
"use client";

import { Circle, CircleCheck, CircleX } from "lucide-react";

import type { MemberRole } from "@/lib/api-bundles";
import { translateOrRaw } from "@/lib/admin-format";
import { useI18n } from "@/lib/i18n";

export function RoleTag({ role, testId }: { role: MemberRole; testId?: string }) {
  const { t } = useI18n();
  return (
    <span className="tag" data-testid={testId}>
      {t(`role.${role}`)}
    </span>
  );
}

const OUTCOME: Record<string, { tone: string; Icon: typeof Circle }> = {
  success: { tone: "muted", Icon: CircleCheck },
  failure: { tone: "fail", Icon: CircleX },
};

export function OutcomePill({ outcome, testId }: { outcome: string; testId?: string }) {
  const { t } = useI18n();
  const { tone, Icon } = OUTCOME[outcome] ?? { tone: "quiet", Icon: Circle };
  return (
    <span className={`pill ${tone}`} data-testid={testId}>
      <Icon size={12} strokeWidth={1.5} aria-hidden />
      {translateOrRaw(t, `outcome.${outcome}`, outcome)}
    </span>
  );
}
