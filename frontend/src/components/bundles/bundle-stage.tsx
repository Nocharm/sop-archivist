// 묶음 안 화면의 틀 - 묶음을 읽어 머리 줄(코드 · 제목 · 출력 언어 · 내 역할 · 묶음 사유 · 구성원)을 그리고, 그 아래에 단계의 내용을 둔다.
// 묶음 사유는 머리 줄 안에 한 줄로 줄여 두고 ▾로 펼친다(사용자 결정 2026-12-05 D18 - 사유 줄이 화면 높이를 늘 차지하지 않게).
// 아직 없는 단계는 빈 화면(EmptyState)을 넘긴다. 묶음을 못 열면(없거나 구성원이 아님) 목록으로 가는 길만 보인다.
"use client";

import { ChevronDown, Loader2, Pencil, Users } from "lucide-react";
import { useState, type ReactNode } from "react";

import { BundleLoadError } from "@/components/bundle-load-error";
import { BundleEditModal } from "@/components/bundles/bundle-edit-modal";
import { MembersModal } from "@/components/bundles/members-modal";
import { RoleTag } from "@/components/status";
import { Truncate } from "@/components/ui/motion";
import { useBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

type OpenModal = "edit" | "members" | null;

interface BundleStageProps {
  testId: string;
  children: ReactNode;
  /** 단계 내용이 남은 높이를 채운다 - 칸마다 따로 굴리는 화면(Assign)에서. 기본은 화면 전체가 굴린다 */
  fill?: boolean;
}

export function BundleStage({ testId, children, fill = false }: BundleStageProps) {
  const { t } = useI18n();
  const bundleId = useRouteBundleId();
  const { bundle, error, reload } = useBundle(bundleId);
  const [open, setOpen] = useState<OpenModal>(null);
  const [isJustificationOpen, setIsJustificationOpen] = useState(false);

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
      <div className="bundle-head flex min-h-[48px] items-center gap-x-3 border-b border-line px-[var(--pad)] py-1.5">
        <span className="font-mono text-[12px] text-ink-3" data-testid="bundle-code">
          {bundle.code}
        </span>
        <h1 className="page-title min-w-0" data-testid="bundle-title">
          <Truncate text={bundle.title} />
        </h1>
        <span className="tag flex-none" data-testid="bundle-output-lang">
          {t(`bundles.lang.${bundle.output_lang}`)}
        </span>
        {bundle.my_role && <RoleTag role={bundle.my_role} testId="bundle-my-role" />}
        {bundle.default_justification === "" ? (
          <span className="flex-1" />
        ) : (
          <button type="button" className="bundle-just" aria-expanded={isJustificationOpen} data-testid="bundle-justification" onClick={() => setIsJustificationOpen((isOpen) => !isOpen)}>
            <span className="bundle-just-label">{t("bundles.field.justification")}</span>
            <span className="bundle-just-text">{bundle.default_justification}</span>
            <ChevronDown size={14} strokeWidth={1.5} className="bundle-just-chevron" aria-hidden />
          </button>
        )}
        <button type="button" className="btn ghost" data-testid="bundle-members" onClick={() => setOpen("members")}>
          <Users size={14} strokeWidth={1.5} aria-hidden />
          {t("members.title")}
          <span className="tabular-nums text-ink-3">{bundle.members.length}</span>
        </button>
        {(bundle.my_role === "owner" || bundle.can_delete) && (
          <button type="button" className="btn ghost" data-testid="bundle-edit" onClick={() => setOpen("edit")}>
            <Pencil size={14} strokeWidth={1.5} aria-hidden />
            {t("bundles.edit")}
          </button>
        )}
      </div>
      {isJustificationOpen && bundle.default_justification !== "" && (
        <p className="whitespace-pre-wrap border-b border-line px-[var(--pad)] py-2 text-[13px] text-ink-2" data-testid="bundle-justification-full">
          {bundle.default_justification}
        </p>
      )}
      {children}
      {open === "edit" && <BundleEditModal bundle={bundle} canEdit={bundle.my_role === "owner"} onClose={() => setOpen(null)} />}
      {open === "members" && <MembersModal bundle={bundle} onClose={() => setOpen(null)} />}
    </div>
  );
}
