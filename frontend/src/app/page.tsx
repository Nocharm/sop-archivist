// 홈 = 묶음 목록 - 내가 구성원인 묶음을 최근 순으로 보이고(bundle.admin이면 전부), 권한이 있으면 New bundle 창으로 새 묶음을 만든다. 워드마크와 로그인 복귀가 이리로 온다.
"use client";

import { FolderOpen, Plus, RefreshCw, UserRoundX } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { BundleCards } from "@/components/bundles/bundle-cards";
import { BundleRowMenu, hasBundleMenu } from "@/components/bundles/bundle-row-menu";
import { NewBundleModal } from "@/components/bundles/new-bundle-modal";
import { RoleTag } from "@/components/status";
import { DataList, ListViewToggle, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { Truncate } from "@/components/ui/motion";
import { ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/access";
import { listBundles, type Bundle, type BundleListItem, type BundleProgress } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { putBundle } from "@/lib/bundle-store";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";
import { useMe } from "@/lib/session";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useListView } from "@/lib/use-list-view";
import { useLoaded } from "@/lib/use-loaded";
import { useProgressiveList } from "@/lib/use-progressive-list";

const SKELETON_ROWS = 3;
const LIST_KEY = "bundles";

/** 직원 목록에 없거나 떠난 계정(backend sop/membership.py inactive_account) */
function isInactive(error: unknown): boolean {
  return error instanceof ApiError && error.rule?.code === "inactive_account";
}

function ProgressValue({ progress }: { progress: BundleProgress }) {
  if (progress.paragraphs === 0) return <span className="text-ink-4">–</span>;
  const percent = Math.round((progress.assigned / progress.paragraphs) * 100);
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="tabular-nums">
        {progress.assigned}
        <span className="text-ink-3">{` / ${progress.paragraphs}`}</span>
      </span>
      <span className="track w-16" aria-hidden>
        <i style={{ width: `${percent}%` }} />
      </span>
    </span>
  );
}

export default function BundleListPage() {
  const { t } = useI18n();
  const me = useMe();
  const { data, error, isLoading, reload } = useLoaded(listBundles);
  const showSkeleton = useDelayedFlag(isLoading && data === null);
  const [creating, setCreating] = useState(false);
  const canCreate = hasPermission(me, "bundle.create");
  const rows = useProgressiveList(data ?? [], "bundles");
  const view = useListView(LIST_KEY, "cards"); // 카드형이 기본(사용자 결정 2026-12-05 D28), 고른 보기는 이 브라우저가 기억

  // 만든 묶음을 캐시에 넣고 바로 연다 - 목록에 돌아오면 다시 읽어 그 줄이 보인다
  function handleCreated(bundle: Bundle) {
    putBundle(bundle);
    navigate(`/bundles/${bundle.id}`, { immediate: true });
  }

  const columns: DataColumn<BundleListItem>[] = [
    {
      key: "title",
      header: t("bundles.colTitle"),
      card: "title",
      grow: true,
      minWidth: 240,
      skeletonWidth: 220,
      cell: (bundle) => (
        <span className="dl-title-row flex min-w-0 items-center gap-x-2 gap-y-1">
          <Link
            href={`/bundles/${bundle.id}`}
            data-testid={`bundles-link-${bundle.id}`}
            className="min-w-0 font-semibold text-ink hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="mr-2 font-mono text-[12px] text-ink-3" data-testid={`bundles-code-${bundle.id}`}>
              {bundle.code}
            </span>
            <Truncate text={bundle.title} />
          </Link>
        </span>
      ),
    },
    {
      key: "lang",
      header: t("bundles.colLang"),
      card: "badge",
      nowrap: true,
      skeletonWidth: 64,
      cell: (bundle) => (
        <span className="tag" data-testid={`bundles-lang-${bundle.id}`}>
          {t(`bundles.lang.${bundle.output_lang}`)}
        </span>
      ),
    },
    {
      key: "role",
      header: t("bundles.colRole"),
      card: "badge",
      nowrap: true,
      skeletonWidth: 56,
      // 구성원이 아닌 채 보는 묶음(bundle.admin)은 역할이 없다
      cell: (bundle) => (bundle.my_role ? <RoleTag role={bundle.my_role} /> : <span className="text-ink-4">–</span>),
    },
    {
      key: "docs",
      header: t("bundles.colDocs"),
      align: "end",
      nowrap: true,
      skeletonWidth: 72,
      cellTestId: (bundle) => `bundles-docs-${bundle.id}`,
      cell: (bundle) => (
        <span className="tabular-nums text-ink-2">{t("bundles.docCounts", { asis: bundle.n_asis_docs, tobe: bundle.n_tobe_docs })}</span>
      ),
    },
    {
      key: "assigned",
      header: t("bundles.colAssigned"),
      align: "end",
      nowrap: true,
      skeletonWidth: 110,
      cellTestId: (bundle) => `bundles-assigned-${bundle.id}`,
      cell: (bundle) => <ProgressValue progress={bundle.progress} />,
    },
    {
      key: "updated",
      header: t("bundles.colUpdated"),
      nowrap: true,
      skeletonWidth: 120,
      cell: (bundle) => <span className="tabular-nums text-ink-2">{formatKst(bundle.updated_at)}</span>,
    },
  ];
  if (data?.some(hasBundleMenu)) {
    columns.push({ key: "menu", header: <span className="sr-only">{t("bundles.menu")}</span>, align: "end", nowrap: true, cell: (bundle) => <BundleRowMenu bundle={bundle} onChanged={reload} /> });
  }

  return (
    <div className="dense min-h-full bg-surface">
      <div className="flex h-[52px] items-center justify-between gap-3 border-b border-line px-[var(--pad)]">
        <h1 className="page-title ul">{t("bundles.title")}</h1>
        <div className="flex items-center gap-2">
          <ListViewToggle listKey={LIST_KEY} view={view} testId="bundles-view" />
          {canCreate && (
            <button type="button" className="btn pri" data-testid="bundles-new" onClick={() => setCreating(true)}>
              <Plus size={16} strokeWidth={1.5} aria-hidden />
              {t("bundles.new")}
            </button>
          )}
        </div>
      </div>

      {isInactive(error) && data === null ? (
        // 다시 시도가 소용없는 거절 - 무엇을 기다리고 누구에게 알릴지를 적는다
        <EmptyState icon={UserRoundX} testId="bundles-inactive" title={t("bundles.inactiveTitle")} body={t("bundles.inactiveBody", { id: me.login_id })} />
      ) : error !== null && data === null ? (
        <div data-testid="bundles-error" className="flex items-center gap-3 px-[var(--pad)] py-6 text-ink-2">
          {humanizeApiError(error, t)}
          <button type="button" className="btn" data-testid="bundles-retry" onClick={reload}>
            <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
            {t("common.retry")}
          </button>
        </div>
      ) : data !== null && data.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          testId="bundles-empty"
          title={t("bundles.emptyTitle")}
          body={canCreate ? t("bundles.emptyCreate") : t("bundles.empty")}
          action={
            canCreate && (
              <button type="button" className="btn pri" data-testid="bundles-empty-new" onClick={() => setCreating(true)}>
                <Plus size={16} strokeWidth={1.5} aria-hidden />
                {t("bundles.new")}
              </button>
            )
          }
        />
      ) : view === "cards" ? (
        <BundleCards
          rows={data === null ? null : rows.visible}
          onOpen={(bundle) => navigate(`/bundles/${bundle.id}`)}
          onChanged={reload}
          more={{ hasMore: rows.hasMore, sentinelRef: rows.sentinelRef, testId: "bundles-more" }}
          testId="bundles-list"
        />
      ) : (
        <DataList
          view={view}
          rows={data === null ? null : rows.visible}
          columns={columns}
          getRowKey={(bundle) => bundle.id}
          testId="bundles-list"
          rowTestId={(bundle) => `bundles-row-${bundle.id}`}
          onRowClick={(bundle) => navigate(`/bundles/${bundle.id}`)}
          hasRowLink
          showSkeleton={showSkeleton}
          skeletonRows={SKELETON_ROWS}
          more={{ hasMore: rows.hasMore, sentinelRef: rows.sentinelRef, testId: "bundles-more" }}
        />
      )}

      {creating && <NewBundleModal onClose={() => setCreating(false)} onCreated={handleCreated} />}
    </div>
  );
}
