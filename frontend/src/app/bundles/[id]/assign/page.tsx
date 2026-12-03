// Assign 단계 - As-is 번호 묶음마다 To-be 섹션을 고르는 자리. 배정 화면이 들어오기 전까지는 빈 화면이다.
"use client";

import { ListTree } from "lucide-react";

import { BundleStage } from "@/components/bundles/bundle-stage";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";

export default function BundleAssignPage() {
  const { t } = useI18n();
  return (
    <BundleStage testId="assign">
      <EmptyState icon={ListTree} testId="assign-empty" title={t("stage.assign.emptyTitle")} body={t("stage.assign.emptyBody")} />
    </BundleStage>
  );
}
