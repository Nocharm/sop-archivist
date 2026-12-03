// 묶음 첫 화면 = Documents 단계 - As-is · To-be 문서를 올리는 자리. 업로드가 들어오기 전까지는 빈 화면이다.
"use client";

import { Files } from "lucide-react";

import { BundleStage } from "@/components/bundles/bundle-stage";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";

export default function BundleDocumentsPage() {
  const { t } = useI18n();
  return (
    <BundleStage testId="documents">
      <EmptyState icon={Files} testId="documents-empty" title={t("stage.documents.emptyTitle")} body={t("stage.documents.emptyBody")} />
    </BundleStage>
  );
}
