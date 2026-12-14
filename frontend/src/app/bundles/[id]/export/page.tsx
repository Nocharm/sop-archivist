// Export 단계 - 남은 일을 보고 결과 Excel을 미리 본 뒤 받는 자리. 본문은 components/export/export-board.tsx.
"use client";

import { BundleStage } from "@/components/bundles/bundle-stage";
import { ExportBoard } from "@/components/export/export-board";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

export default function BundleExportPage() {
  const bundleId = useRouteBundleId();
  return (
    <BundleStage testId="export" readsContent>
      <ExportBoard bundleId={bundleId} />
    </BundleStage>
  );
}
