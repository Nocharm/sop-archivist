// 묶음 아이콘 판(N6-R5) - 처음 보는 아이콘 종류에 묶음 출력 언어로 이름을 붙인다. 본문은 components/icons/icon-board.tsx(배정 화면 창과 같은 판).
"use client";

import { BundleStage } from "@/components/bundles/bundle-stage";
import { IconBoard } from "@/components/icons/icon-board";
import { useBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

export default function BundleIconsPage() {
  const bundleId = useRouteBundleId();
  return (
    <BundleStage testId="icons">
      <IconsContent bundleId={bundleId} />
    </BundleStage>
  );
}

function IconsContent({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  const { bundle } = useBundle(bundleId);
  if (bundle === null) return null;
  return (
    <div className="space-y-3 px-[var(--pad)] py-4">
      <h2 className="text-base font-semibold">{t("icons.title")}</h2>
      <IconBoard bundleId={bundleId} lang={bundle.output_lang} canWrite={bundle.my_role != null} />
    </div>
  );
}
