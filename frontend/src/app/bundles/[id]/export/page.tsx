// Export 단계 - 남은 일을 보고 결과 Excel을 받는 자리. 내보내기가 들어오기 전까지는 빈 화면이다.
"use client";

import { FileSpreadsheet } from "lucide-react";

import { BundleStage } from "@/components/bundles/bundle-stage";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";

export default function BundleExportPage() {
  const { t } = useI18n();
  return (
    <BundleStage testId="export">
      <EmptyState icon={FileSpreadsheet} testId="export-empty" title={t("stage.export.emptyTitle")} body={t("stage.export.emptyBody")} />
    </BundleStage>
  );
}
