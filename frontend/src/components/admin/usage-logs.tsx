// 관리 > Usage 기록 판(탭 둘) - 오류 · 느린 요청(요청 번호로 서버 로그를 찾는다)과 쓰기 기록(누가 무엇을 바꿨나, 권한 변경 줄은 permission.manage에게만). 서버 커서로 이어 받는다.
"use client";

import { Archive, Copy, PencilLine, ScrollText, Search, ServerCrash, Timer, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PersonCardProvider, PersonChip } from "@/components/admin/usage-person-card";
import { UsageScroll } from "@/components/admin/usage-scroll";
import { BundlesTable, PeopleTable, USAGE_BUNDLES_LIST_KEY, USAGE_PEOPLE_LIST_KEY } from "@/components/admin/usage-tables";
import { ClampText } from "@/components/ui/clamp-text";
import { DataList, ListViewToggle, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { showToast } from "@/components/ui/toast";
import { Select, type SelectOption } from "@/components/ui/select";
import { formatCount, translateOrRaw } from "@/lib/admin-format";
import { listRequests, listWrites, type RequestKind, type RequestRow, type UsageBundle, type UsagePerson, type WriteFilter, type WriteRow } from "@/lib/api-usage";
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
type PaneTab = "people" | "bundles" | "problems" | "writes";
type ListView = ReturnType<typeof useListView>;
const TABLE_TABS: readonly PaneTab[] = ["people", "bundles"];
const LOG_TABS: readonly PaneTab[] = ["problems", "writes"];
const PANE_TAB_ICONS: Record<PaneTab, LucideIcon> = { people: Users, bundles: Archive, problems: TriangleAlert, writes: PencilLine };
const PANE_TAB_LABELS: Record<PaneTab, string> = { people: "usage.people.title", bundles: "usage.bundles.title", problems: "usage.logs.tab.problems", writes: "usage.logs.tab.writes" };
// 탭 식별자는 판을 합치기 전 그대로(스모크가 읽는다)
const PANE_TAB_TEST_IDS: Record<PaneTab, string> = { people: "usage-tables-tab-people", bundles: "usage-tables-tab-bundles", problems: "usage-logs-tab-problems", writes: "usage-logs-tab-writes" };
const PANE_VIEW_TEST_IDS: Record<PaneTab, string> = { people: "usage-people-view", bundles: "usage-bundles-view", problems: "usage-requests-view", writes: "usage-writes-view" };
const REQUESTS_LIST_KEY = "usage-requests";
const WRITES_LIST_KEY = "usage-writes";
const PANE_LIST_KEYS: Record<PaneTab, string> = { people: USAGE_PEOPLE_LIST_KEY, bundles: USAGE_BUNDLES_LIST_KEY, problems: REQUESTS_LIST_KEY, writes: WRITES_LIST_KEY };
const KIND_ICONS = { error: ServerCrash, slow: Timer } as const;
/** 날 묶음 머리 - 열쇠는 KST 날(자정 앞뒤 줄이 같은 날 머리 아래로), 줄에는 시각만 */
function useDayGroup(lang: string) {
  const label = new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "short", day: "numeric", weekday: "short" });
  return (iso: string) => ({ key: formatKst(iso).slice(0, 10), label: label.format(new Date(iso)) });
}

// 쓰기 기록 거름에서 권한 변경 줄만 고르는 값(서버 lists.ACCESS_FEATURE)
const ACCESS_FEATURE = "access";

interface UsageLogsProps {
  /** 위 거름(묶음 · 사람) - 쓰기 기록에도 그대로 걸린다 */
  filter: WriteFilter;
  /** 쓰기 기능 키(기록 설정의 write 갈래) - 쓰기 기록 기능 거름의 선택지 */
  writeFeatures: readonly string[];
  /** 권한 변경 줄이 섞이는 사람 - 서버도 같은 기준으로 거른다 */
  canSeeAccess: boolean;
  /** 사람 창의 이 사람만 보기 - 머리 줄 사람 거름을 바꾼다 */
  onShowOnly: (loginId: string) => void;
  /** 사람 · 묶음 표 - 요약을 아직 못 받았으면 null(두 탭은 빈 칸) */
  tables: { people: readonly UsagePerson[]; bundles: readonly UsageBundle[]; today: string; isStale: boolean } | null;
}

/** 아래 판 하나 - 탭 넷(사람 · 묶음 │ 오류 · 느림 · 쓰기 기록). 머리 오른쪽은 지금 탭의 표 · 카드 바꾸기, 목록은 판 안에서 굴린다 */
export function UsageLogs({ filter, writeFeatures, canSeeAccess, onShowOnly, tables }: UsageLogsProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<PaneTab>("people");
  const views: Record<PaneTab, ListView> = {
    people: useListView(USAGE_PEOPLE_LIST_KEY),
    bundles: useListView(USAGE_BUNDLES_LIST_KEY),
    problems: useListView(REQUESTS_LIST_KEY),
    writes: useListView(WRITES_LIST_KEY),
  };
  const counts: Partial<Record<PaneTab, number>> = tables ? { people: tables.people.length, bundles: tables.bundles.length } : {};
  const isTableEmpty = (tab === "people" || tab === "bundles") && (counts[tab] ?? 0) === 0;
  const renderTab = (key: PaneTab) => {
    const Icon = PANE_TAB_ICONS[key];
    const count = counts[key];
    return (
      <button key={key} type="button" role="tab" aria-selected={tab === key} data-testid={PANE_TAB_TEST_IDS[key]} onClick={() => setTab(key)}>
        <Icon size={15} strokeWidth={1.5} aria-hidden />
        {t(PANE_TAB_LABELS[key])}
        {count !== undefined && <span className="adm-usage-tabcount">{formatCount(count)}</span>}
      </button>
    );
  };
  return (
    <PersonCardProvider people={tables?.people ?? []} today={tables?.today ?? ""} onShowOnly={onShowOnly}>
    <section className="adm-usage-pane" data-testid="usage-logs">
      <div className="adm-picktabs adm-usage-pane-head">
        <div role="tablist" aria-label={t("usage.logs.label")}>
          {TABLE_TABS.map(renderTab)}
          <span className="adm-usage-tabsep" aria-hidden />
          {LOG_TABS.map(renderTab)}
        </div>
        {/* 기록 탭은 받은 줄을 아는 도구 줄 오른쪽에 둔다 - 빈 기록에는 숨긴다 */}
        {(tab === "people" || tab === "bundles") && <ListViewToggle listKey={PANE_LIST_KEYS[tab]} view={views[tab]} testId={PANE_VIEW_TEST_IDS[tab]} isEmpty={isTableEmpty} />}
      </div>
      {tab === "people" || tab === "bundles" ? (
        tables === null ? (
          <div className="adm-usage-scroll" aria-hidden />
        ) : tab === "people" ? (
          <PeopleTable people={tables.people} today={tables.today} view={views.people} isStale={tables.isStale} />
        ) : (
          <BundlesTable bundles={tables.bundles} view={views.bundles} isStale={tables.isStale} />
        )
      ) : tab === "problems" ? (
        <RequestLog view={views.problems} />
      ) : (
        // 거름이 바뀌면 처음부터 다시 받는다 - 커서는 거름마다 따로다
        <WriteLog key={`${filter.bundleId ?? ""}|${filter.loginId ?? ""}`} filter={filter} writeFeatures={writeFeatures} canSeeAccess={canSeeAccess} view={views.writes} />
      )}
    </section>
    </PersonCardProvider>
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
  return <PersonChip loginId={loginId} name={name} />;
}

function RequestLog({ view }: { view: ListView }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<RequestKind>("error");
  const pills = (
    <span className="adm-pills" role="group" aria-label={t("usage.logs.kind.label")}>
      {REQUEST_KINDS.map((key) => {
        const Icon = KIND_ICONS[key];
        return (
          <button key={key} type="button" className="adm-pill adm-usage-pill" aria-pressed={kind === key} data-testid={`usage-requests-kind-${key}`} onClick={() => setKind(key)}>
            <Icon size={14} strokeWidth={1.5} aria-hidden />
            {t(`usage.logs.kind.${key}`)}
          </button>
        );
      })}
    </span>
  );
  return <RequestList key={kind} kind={kind} tools={pills} view={view} />;
}

function RequestList({ kind, tools, view }: { kind: RequestKind; tools: ReactNode; view: ListView }) {
  const { t, lang } = useI18n();
  const dayGroup = useDayGroup(lang);
  const list = useCursorList<RequestRow>((last) => listRequests(kind, last?.id ?? null, PAGE), PAGE);
  const columns: DataColumn<RequestRow>[] = [
    { key: "time", header: t("usage.logs.column.time"), card: "badge", nowrap: true, cell: (row) => <span className="tabular-nums text-ink-2">{formatKst(row.at).slice(11)}</span> },
    {
      key: "request",
      header: t("usage.logs.column.request"),
      card: "title",
      grow: true,
      minWidth: 200,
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
      tools={tools}
      hasMore={list.hasMore}
      error={list.error}
      onRetry={list.retry}
      sentinelRef={list.sentinelRef}
      view={view}
      rows={list.items}
      columns={columns}
      testId="usage-requests"
      listKey={REQUESTS_LIST_KEY}
      getRowKey={(row) => row.id}
      getRowGroup={(row) => dayGroup(row.at)}
      emptyTitle={t(`usage.logs.empty.${kind}`)}
    />
  );
}

function WriteLog({ filter, writeFeatures, canSeeAccess, view }: Pick<UsageLogsProps, "filter" | "writeFeatures" | "canSeeAccess"> & { view: ListView }) {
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
      view={view}
      featureSelect={<Select testId="usage-writes-feature" ariaLabel={t("usage.logs.feature.label")} value={feature} options={options} width={220} onChange={setFeature} />}
    />
  );
}

function WriteList({ filter, featureSelect, view }: { filter: WriteFilter; featureSelect: ReactNode; view: ListView }) {
  const { t, lang } = useI18n();
  const dayGroup = useDayGroup(lang);
  const list = useCursorList<WriteRow>((last) => listWrites(filter, last?.key ?? null, PAGE), PAGE);
  const [text, setText] = useState("");
  const needle = text.trim().toLowerCase();
  const rows = needle === "" ? list.items : list.items.filter((row) => `${readWriteLabel(row, t)} ${row.name} ${row.login_id} ${row.bundle_title ?? ""}`.toLowerCase().includes(needle));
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
    <LogList
        tools={
          <>
            {featureSelect}
            <label className="adm-search w-[min(220px,100%)]">
              <Search size={14} strokeWidth={1.5} aria-hidden />
              <input type="text" data-testid="usage-writes-search" value={text} maxLength={200} placeholder={t("usage.logs.search")} aria-label={t("usage.logs.search")} onChange={(event) => setText(event.target.value)} />
            </label>
          </>
        }
        hasMore={list.hasMore}
        error={list.error}
        onRetry={list.retry}
        sentinelRef={list.sentinelRef}
        view={view}
        rows={rows}
        columns={columns}
        testId="usage-writes"
        listKey={WRITES_LIST_KEY}
        getRowKey={(row) => row.key}
        // data-kind · data-action은 식별 전용(스모크가 어떤 줄인지 읽는다)
        getRowData={(row) => ({ "data-kind": row.kind, "data-action": row.action ?? row.feature ?? "" })}
        getRowGroup={(row) => dayGroup(row.at)}
        emptyTitle={list.items.length === 0 ? t("usage.logs.empty.writes") : t("usage.logs.noMatch")}
      />
  );
}

interface LogListProps<T> {
  /** 표 · 카드 기억 열쇠(useListView) */
  listKey: string;
  /** 목록 위 도구 줄 왼쪽(종류 알약 · 거름 · 찾기) - 굴려도 판 위에 남는다 */
  tools: ReactNode;
  hasMore: boolean;
  error: unknown;
  onRetry: () => void;
  sentinelRef: (node: Element | null) => void;
  view: ListView;
  rows: readonly T[];
  columns: DataColumn<T>[];
  testId: string;
  getRowKey: (row: T) => string | number;
  getRowData?: (row: T) => Record<`data-${string}`, string>;
  getRowGroup?: (row: T) => { key: string; label: string };
  emptyTitle: string;
}

/** 두 목록이 같이 쓰는 몸통 - 보기 바꾸기 · 오류와 다시 · 빈 안내 · 이어 받기 표지 */
function LogList<T>({ tools, listKey, hasMore, error, onRetry, sentinelRef, view, rows, columns, testId, getRowKey, getRowData, getRowGroup, emptyTitle }: LogListProps<T>) {
  const { t } = useI18n();
  return (
    <>
      <div className="adm-usage-pane-tools">
        {tools}
        <span className="adm-note adm-usage-shown" data-testid={`${testId}-shown`}>
          {t(hasMore ? "usage.logs.shownMore" : "usage.logs.shownAll", { count: formatCount(rows.length) })}
        </span>
        <ListViewToggle listKey={listKey} view={view} testId={`${testId}-view`} isEmpty={rows.length === 0} />
      </div>
      <UsageScroll label={t(testId === "usage-requests" ? "usage.logs.tab.problems" : "usage.logs.tab.writes")} testId={`${testId}-scroll`}>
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
          />
        )}
        {hasMore && <div ref={sentinelRef} className="adm-more" data-testid={`${testId}-more`} aria-hidden />}
      </UsageScroll>
    </>
  );
}
