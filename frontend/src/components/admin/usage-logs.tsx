// 관리 > Usage 아래 기록 탭 둘 - 오류 · 느린 요청(요청 번호로 서버 로그를 찾는다)과 쓰기 기록(누가 무엇을 바꿨나, 권한 변경 줄은 permission.manage에게만). 서버 커서로 이어 받는다.
"use client";

import { Copy, ScrollText, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { ClampText } from "@/components/ui/clamp-text";
import { DataList, ListViewToggle, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { showToast } from "@/components/ui/toast";
import { Select, type SelectOption } from "@/components/ui/select";
import { formatCount, translateOrRaw } from "@/lib/admin-format";
import { listRequests, listWrites, type RequestKind, type RequestRow, type WriteFilter, type WriteRow } from "@/lib/api-usage";
import { humanizeApiError } from "@/lib/api-errors";
import { copyText } from "@/lib/clipboard";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useCursorList } from "@/lib/use-cursor-list";
import { useListView } from "@/lib/use-list-view";
import { formatDuration, readWriteLabel } from "@/lib/usage-model";

// 한 번에 이어 받는 줄 수 - 서버 상한은 200
const PAGE = 50;
const REQUEST_KINDS: readonly RequestKind[] = ["error", "slow"];
type LogTab = "problems" | "writes";
const LOG_TABS: readonly LogTab[] = ["problems", "writes"];
// 쓰기 기록 거름에서 권한 변경 줄만 고르는 값(서버 lists.ACCESS_FEATURE)
const ACCESS_FEATURE = "access";

interface UsageLogsProps {
  /** 위 거름(묶음 · 사람) - 쓰기 기록에도 그대로 걸린다 */
  filter: WriteFilter;
  /** 쓰기 기능 키(기록 설정의 write 갈래) - 쓰기 기록 기능 거름의 선택지 */
  writeFeatures: readonly string[];
  /** 권한 변경 줄이 섞이는 사람 - 서버도 같은 기준으로 거른다 */
  canSeeAccess: boolean;
}

export function UsageLogs({ filter, writeFeatures, canSeeAccess }: UsageLogsProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<LogTab>("problems");
  return (
    <section className="space-y-3" data-testid="usage-logs">
      <div className="adm-picktabs">
        <div role="tablist" aria-label={t("usage.logs.label")}>
          {LOG_TABS.map((key) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} data-testid={`usage-logs-tab-${key}`} onClick={() => setTab(key)}>
              {t(`usage.logs.tab.${key}`)}
            </button>
          ))}
        </div>
      </div>
      {tab === "problems" ? (
        <RequestLog />
      ) : (
        // 거름이 바뀌면 처음부터 다시 받는다 - 커서는 거름마다 따로다
        <WriteLog key={`${filter.bundleId ?? ""}|${filter.loginId ?? ""}`} filter={filter} writeFeatures={writeFeatures} canSeeAccess={canSeeAccess} />
      )}
    </section>
  );
}

function CopyRefButton({ requestId }: { requestId: string }) {
  const { t } = useI18n();
  const copy = () => {
    void copyText(requestId).then((copied) => {
      if (copied) showToast(t("serverError.copied", { ref: requestId }), "ok");
    });
  };
  return (
    <button type="button" className="adm-icon-btn" aria-label={t("usage.logs.copyRef")} data-tip={t("usage.logs.copyRef")} data-testid={`usage-requests-copy-${requestId}`} onClick={copy}>
      <Copy size={14} strokeWidth={1.5} aria-hidden />
    </button>
  );
}

function PersonCell({ name, loginId }: { name: string; loginId: string | null }) {
  const { t } = useI18n();
  if (!loginId) return <span className="text-ink-3">{t("usage.logs.anonymous")}</span>;
  return (
    <span className="grid min-w-0">
      <span className="truncate">{name || loginId}</span>
      {name && <span className="adm-c truncate">{loginId}</span>}
    </span>
  );
}

function RequestLog() {
  const { t } = useI18n();
  const [kind, setKind] = useState<RequestKind>("error");
  return (
    <div className="space-y-3">
      <span className="adm-pills" role="group" aria-label={t("usage.logs.kind.label")}>
        {REQUEST_KINDS.map((key) => (
          <button key={key} type="button" className="adm-pill" aria-pressed={kind === key} data-testid={`usage-requests-kind-${key}`} onClick={() => setKind(key)}>
            {t(`usage.logs.kind.${key}`)}
          </button>
        ))}
      </span>
      <RequestList key={kind} kind={kind} />
    </div>
  );
}

function RequestList({ kind }: { kind: RequestKind }) {
  const { t } = useI18n();
  const list = useCursorList<RequestRow>((last) => listRequests(kind, last?.id ?? null, PAGE), PAGE);
  const view = useListView("usage-requests");
  const columns: DataColumn<RequestRow>[] = [
    { key: "time", header: t("usage.logs.column.time"), card: "badge", nowrap: true, cell: (row) => <span className="tabular-nums text-ink-2">{formatKst(row.at)}</span> },
    {
      key: "request",
      header: t("usage.logs.column.request"),
      card: "title",
      grow: true,
      minWidth: 240,
      cell: (row) => (
        <span className="grid min-w-0">
          <span className="truncate">{translateOrRaw(t, `usage.feature.${row.feature ?? "other"}`, row.feature ?? "other")}</span>
          <span className="adm-c truncate font-mono">{`${row.method} ${row.route}`}</span>
        </span>
      ),
    },
    { key: "status", header: t("usage.logs.column.status"), align: "end", nowrap: true, cell: (row) => <span className="tabular-nums" data-bad={row.status >= 500 ? "" : undefined}>{row.status}</span> },
    { key: "duration", header: t("usage.logs.column.duration"), align: "end", nowrap: true, cell: (row) => <span className="tabular-nums">{formatDuration(row.duration_ms)}</span> },
    { key: "person", header: t("usage.logs.column.person"), card: "body", minWidth: 140, cell: (row) => <PersonCell name={row.name} loginId={row.login_id} /> },
    {
      key: "ref",
      header: t("usage.logs.column.ref"),
      nowrap: true,
      cell: (row) => (
        <span className="inline-flex items-center gap-1">
          <span className="font-mono text-ink-2">{row.request_id}</span>
          <CopyRefButton requestId={row.request_id} />
        </span>
      ),
    },
  ];
  return (
    <LogList
      hasMore={list.hasMore}
      error={list.error}
      onRetry={list.retry}
      total={list.items.length}
      sentinelRef={list.sentinelRef}
      view={view}
      listKey="usage-requests"
      rows={list.items}
      columns={columns}
      testId="usage-requests"
      getRowKey={(row) => row.id}
      emptyTitle={t(`usage.logs.empty.${kind}`)}
    />
  );
}

function WriteLog({ filter, writeFeatures, canSeeAccess }: UsageLogsProps) {
  const { t } = useI18n();
  const [feature, setFeature] = useState("");
  const options: SelectOption<string>[] = [
    { value: "", label: t("usage.logs.feature.all") },
    ...(canSeeAccess ? [{ value: ACCESS_FEATURE, label: t("usage.logs.feature.access") }] : []),
    ...writeFeatures.filter((key) => !key.startsWith("access.")).map((key) => ({ value: key, label: translateOrRaw(t, `usage.feature.${key}`, key) })),
  ];
  return (
    <WriteList
      key={feature}
      filter={{ ...filter, feature: feature === "" ? undefined : feature }}
      featureSelect={<Select testId="usage-writes-feature" ariaLabel={t("usage.logs.feature.label")} value={feature} options={options} width={220} onChange={setFeature} />}
    />
  );
}

function WriteList({ filter, featureSelect }: { filter: WriteFilter; featureSelect: ReactNode }) {
  const { t, lang } = useI18n();
  const list = useCursorList<WriteRow>((last) => listWrites(filter, last?.key ?? null, PAGE), PAGE);
  const view = useListView("usage-writes");
  const [text, setText] = useState("");
  const needle = text.trim().toLowerCase();
  const rows = needle === "" ? list.items : list.items.filter((row) => `${readWriteLabel(row, t)} ${row.name} ${row.login_id} ${row.bundle_title ?? ""}`.toLowerCase().includes(needle));
  const dayLabel = new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "short", day: "numeric", weekday: "short" });
  const columns: DataColumn<WriteRow>[] = [
    { key: "what", header: t("usage.logs.column.what"), card: "title", grow: true, minWidth: 260, cell: (row) => <ClampText text={readWriteLabel(row, t)} /> },
    {
      key: "bundle",
      header: t("usage.logs.column.bundle"),
      minWidth: 160,
      cell: (row) =>
        row.bundle_id === null ? null : row.bundle_title !== null ? (
          <span className="truncate">{row.bundle_title}</span>
        ) : (
          <span className="text-ink-3">{t("usage.logs.bundleHidden", { id: row.bundle_id })}</span>
        ),
    },
    { key: "person", header: t("usage.logs.column.person"), card: "body", minWidth: 140, cell: (row) => <PersonCell name={row.name} loginId={row.login_id} /> },
    { key: "time", header: t("usage.logs.column.time"), card: "badge", align: "end", nowrap: true, cell: (row) => <span className="tabular-nums text-ink-2">{formatKst(row.at).slice(11)}</span> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {featureSelect}
        <label className="adm-search w-[min(300px,100%)]">
          <Search size={14} strokeWidth={1.5} aria-hidden />
          <input type="text" data-testid="usage-writes-search" value={text} maxLength={200} placeholder={t("usage.logs.search")} aria-label={t("usage.logs.search")} onChange={(event) => setText(event.target.value)} />
        </label>
      </div>
      <LogList
        hasMore={list.hasMore}
        error={list.error}
        onRetry={list.retry}
        total={list.items.length}
        sentinelRef={list.sentinelRef}
        view={view}
        listKey="usage-writes"
        rows={rows}
        columns={columns}
        testId="usage-writes"
        getRowKey={(row) => row.key}
        // data-kind · data-action은 식별 전용(스모크가 어떤 줄인지 읽는다)
        getRowData={(row) => ({ "data-kind": row.kind, "data-action": row.action ?? row.feature ?? "" })}
        getRowGroup={(row) => ({ key: row.at.slice(0, 10), label: dayLabel.format(new Date(row.at)) })}
        emptyTitle={list.items.length === 0 ? t("usage.logs.empty.writes") : t("usage.logs.noMatch")}
      />
    </div>
  );
}

interface LogListProps<T> {
  hasMore: boolean;
  error: unknown;
  onRetry: () => void;
  /** 받은 줄 수(거르기 전) - 빈 목록과 거른 결과 없음을 가른다 */
  total: number;
  sentinelRef: (node: Element | null) => void;
  view: ReturnType<typeof useListView>;
  listKey: string;
  rows: readonly T[];
  columns: DataColumn<T>[];
  testId: string;
  getRowKey: (row: T) => string | number;
  getRowData?: (row: T) => Record<`data-${string}`, string>;
  getRowGroup?: (row: T) => { key: string; label: string };
  emptyTitle: string;
}

/** 두 목록이 같이 쓰는 몸통 - 보기 바꾸기 · 오류와 다시 · 빈 안내 · 이어 받기 표지 */
function LogList<T>({ hasMore, error, onRetry, total, sentinelRef, view, listKey, rows, columns, testId, getRowKey, getRowData, getRowGroup, emptyTitle }: LogListProps<T>) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="adm-note" data-testid={`${testId}-shown`}>
          {t(hasMore ? "usage.logs.shownMore" : "usage.logs.shownAll", { count: formatCount(rows.length) })}
        </span>
        <ListViewToggle listKey={listKey} view={view} testId={`${testId}-view`} isEmpty={total === 0 && !hasMore} />
      </div>
      {error !== null && (
        <InlineNotice testId={`${testId}-error`} tone="error">
          {humanizeApiError(error, t)}{" "}
          <button type="button" className="adm-link" data-testid={`${testId}-retry`} onClick={onRetry}>
            {t("common.retry")}
          </button>
        </InlineNotice>
      )}
      {!hasMore && error === null && rows.length === 0 && <EmptyState icon={ScrollText} testId={`${testId}-empty`} title={emptyTitle} compact />}
      {rows.length > 0 && (
        <DataList
          view={view}
          rows={rows}
          columns={columns}
          getRowKey={getRowKey}
          testId={`${testId}-table`}
          rowTestId={(row) => `${testId}-row-${getRowKey(row)}`}
          getRowData={getRowData}
          getRowGroup={getRowGroup}
          cardMinWidth={320}
          framed
        />
      )}
      {hasMore && <div ref={sentinelRef} className="adm-more" data-testid={`${testId}-more`} aria-hidden />}
    </div>
  );
}
