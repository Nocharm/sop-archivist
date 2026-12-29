// 묶음 안 화면의 틀 - 묶음을 읽어 단계의 내용을 그린다. 묶음 제목 · Members · Edit bundle은 상단 막대의 묶음 자리(components/bundles/bundle-bar.tsx)에 있다
// (사용자 결정 2026-12-11 Q2 - 옛 머리 줄이 상단 막대의 제목 · 언어를 한 번 더 그리며 48px를 썼다). 제목은 화면 낭독기용 h1로만 둔다.
// 아직 없는 단계는 빈 화면(EmptyState)을 넘긴다. 묶음을 못 열면(없거나 구성원이 아님) 목록으로 가는 길만 보인다. 내용을 읽는 단계(Assign · Export)는
// 묶음의 can_read가 거짓이면(구성원이 아닌 bundle.admin만) 단계 대신 까닭을 보인다 - 서버도 그 읽기를 404로 거절한다.
"use client";

import { Loader2, Lock } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { BundleLoadError } from "@/components/bundle-load-error";
import { IconNamesHost } from "@/components/icons/icon-names-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { useBundle, useMappingResets } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

interface BundleStageProps {
  testId: string;
  children: ReactNode;
  /** 단계 내용이 남은 높이를 채운다 - 칸마다 따로 굴리는 화면(Assign)에서. 기본은 화면 전체가 굴린다 */
  fill?: boolean;
  /** 묶음의 내용(문단 · 매핑 · 결과)을 읽는 단계 - can_read가 거짓이면 그리지 않는다 */
  readsContent?: boolean;
}

export function BundleStage({ testId, children, fill = false, readsContent = false }: BundleStageProps) {
  const { t } = useI18n();
  const bundleId = useRouteBundleId();
  const { bundle, error, reload } = useBundle(bundleId);
  const resets = useMappingResets(bundleId);

  if (bundle === null) {
    if (error !== null) return <BundleLoadError error={error} onRetry={reload} testId={testId} />;
    return (
      <div data-testid={`${testId}-loading`} className="flex items-center justify-center gap-2 py-12 text-ink-3">
        <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden />
        {t("common.loading")}
      </div>
    );
  }

  return (
    <div className={`dense bg-surface ${fill ? "stage-fill" : "min-h-full"}`} data-testid={testId}>
      <h1 className="sr-only">{bundle.title}</h1>
      {readsContent && !bundle.can_read ? <EmptyState icon={Lock} testId={`${testId}-no-content`} title={t("stage.noContent.title")} body={t("stage.noContent.body")} /> : <Fragment key={resets}>{children}</Fragment>}
      <IconNamesHost bundleId={bundleId} canWrite={bundle.my_role != null} />
    </div>
  );
}
