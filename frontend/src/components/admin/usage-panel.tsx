// 관리 > Usage - 누가 · 어느 기능을 얼마나 썼는지(요청 기록 집계). 머리 줄(거름 · 기록 설정) → 숫자 여섯 → 일별 · 기능별 그림 → 아래 판 하나(탭 넷 - 사람 · 묶음 │ 오류 · 느림 · 쓰기 기록). 수 · 꺼짐은 서버 값을 그린다.
// 1280px부터는 스크롤 없는 한 화면 - 아래 판이 남은 높이를 채우고 안에서 굴린다. 기능 그림을 모두 펴면 그 틀을 풀어 아래로 늘어난다.
"use client";

import {
  CirclePause,
  FileDown,
  FileSpreadsheet,
  Save,
  ServerCrash,
  Settings2,
  Timer,
  Upload,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { DailyChart, FeatureChart } from "@/components/admin/usage-charts";
import { UsageExportModal } from "@/components/admin/usage-export-modal";
import { UsageLogs } from "@/components/admin/usage-logs";
import { UsageRecordingModal } from "@/components/admin/usage-recording-modal";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { Select, type SelectOption } from "@/components/ui/select";
import { hasPermission } from "@/lib/access";
import { formatCount, translateOrRaw } from "@/lib/admin-format";
import {
  getRecording,
  getUsageSummary,
  type UsageDays,
  type UsageKpi,
  type UsageSummary,
} from "@/lib/api-usage";
import { humanizeApiError } from "@/lib/api-errors";
import { formatKstShort } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";
import { BUTTON_SECONDARY } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";
import {
  countOffItems,
  formatDelta,
  getOffItemLabelKey,
  listOffItems,
} from "@/lib/usage-model";

const PERIODS: readonly UsageDays[] = [7, 30, 90];
const DEFAULT_DAYS: UsageDays = 7; // 서버 기본값과 같다
// 늘면 나쁜 숫자 - 지난 기간보다 늘었으면 위험 색
const WORSE_WHEN_UP: ReadonlySet<UsageKpi["key"]> = new Set(["errors", "slow"]);
const KPI_ICONS: Record<UsageKpi["key"], LucideIcon> = {
  active_users: Users,
  mapping_saves: Save,
  uploads: Upload,
  exports: FileSpreadsheet,
  errors: ServerCrash,
  slow: Timer,
};

/** 고른 값이 응답 목록에 없어도(그 사람 · 묶음으로 좁혀 다른 쪽 목록이 줄었을 때) 고른 칸은 남긴다 */
function keepSelected(
  options: SelectOption<string>[],
  value: string,
): SelectOption<string>[] {
  if (value === "" || options.some((option) => option.value === value))
    return options;
  return [...options, { value, label: value }];
}

export function UsagePanel() {
  const { t } = useI18n();
  const me = useMe();
  const canEdit = hasPermission(me, "permission.manage");
  const [days, setDays] = useState<UsageDays>(DEFAULT_DAYS);
  const [bundleId, setBundleId] = useState("");
  const [loginId, setLoginId] = useState("");
  const [isRecordingOpen, setIsRecordingOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isFeaturesAll, setIsFeaturesAll] = useState(false);
  const summary = useLoaded(
    (signal) =>
      getUsageSummary(
        days,
        {
          bundleId: bundleId === "" ? undefined : Number(bundleId),
          loginId: loginId === "" ? undefined : loginId,
        },
        signal,
      ),
    `${days}|${bundleId}|${loginId}`,
  );
  const recording = useLoaded(getRecording);
  const tip = useDelegatedTip();

  const data = summary.data;
  const offItems = recording.data ? listOffItems(recording.data) : [];
  const offCount = recording.data ? countOffItems(recording.data) : 0;
  const describeOffItem = (key: string) =>
    translateOrRaw(t, getOffItemLabelKey(key), key);

  const bundleOptions = keepSelected(
    [
      { value: "", label: t("usage.bundle.all") },
      ...(data?.bundles ?? []).map((bundle) => ({
        value: String(bundle.bundle_id),
        label: bundle.is_deleted
          ? t("usage.bundle.deletedOption", { id: bundle.bundle_id })
          : (bundle.title ??
            t("usage.bundle.hiddenOption", { id: bundle.bundle_id })),
      })),
    ],
    bundleId,
  );
  const personOptions = keepSelected(
    [
      { value: "", label: t("usage.person.all") },
      ...(data?.people ?? []).map((person) => ({
        value: person.login_id,
        label: person.name || person.login_id,
      })),
    ],
    loginId,
  );

  const filter = {
    bundleId: bundleId === "" ? undefined : Number(bundleId),
    loginId: loginId === "" ? undefined : loginId,
  };
  return (
    <section
      data-testid="usage-panel"
      className="adm-usage"
      data-grow={isFeaturesAll ? "" : undefined}
      {...tip.handlers}
    >
      <div className="adm-usage-top">
        <PanelTitle
          title={t("admin.tab.usage")}
          info={t("usage.intro")}
          testId="usage-info"
        />
        <div className="adm-usage-filters">
          <div
            className="adm-pills"
            role="group"
            aria-label={t("usage.period")}
            data-testid="usage-days"
          >
            {PERIODS.map((period) => (
              <button
                key={period}
                type="button"
                className="adm-pill"
                aria-pressed={days === period}
                data-testid={`usage-days-${period}`}
                onClick={() => setDays(period)}
              >
                {t("usage.days", { days: period })}
              </button>
            ))}
          </div>
          <Select
            testId="usage-bundle"
            ariaLabel={t("usage.bundle")}
            value={bundleId}
            options={bundleOptions}
            width={220}
            onChange={setBundleId}
          />
          <Select
            testId="usage-person"
            ariaLabel={t("usage.person")}
            value={loginId}
            options={personOptions}
            width={200}
            onChange={setLoginId}
          />
        </div>
        <div className="adm-usage-actions">
          <button
            type="button"
            className={BUTTON_SECONDARY}
            data-testid="usage-export-open"
            onClick={() => setIsExportOpen(true)}
          >
            <FileDown size={16} strokeWidth={1.5} aria-hidden />
            {t("usage.export.open")}
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            data-testid="usage-recording-open"
            disabled={recording.data === null}
            onClick={() => setIsRecordingOpen(true)}
          >
            <Settings2 size={16} strokeWidth={1.5} aria-hidden />
            {t("usage.recording.open")}
            {offCount > 0 && (
              <span className="adm-c">
                · {t("usage.recording.offCount", { n: offCount })}
              </span>
            )}
          </button>
        </div>
      </div>

      {offItems.length > 0 && (
        <div
          className="adm-usage-band"
          role="status"
          data-testid="usage-off-band"
        >
          <CirclePause
            size={16}
            strokeWidth={1.5}
            className="adm-usage-band-icon"
            aria-hidden
          />
          <span>
            {t("usage.off.band", {
              items: offItems
                .map((item) =>
                  t("usage.off.item", {
                    name: describeOffItem(item.key),
                    day: formatKstShort(item.since).slice(0, 5),
                  }),
                )
                .join(" · "),
            })}
          </span>
        </div>
      )}
      {recording.error !== null && (
        <InlineNotice testId="usage-recording-load-error" tone="error">
          {humanizeApiError(recording.error, t)}
        </InlineNotice>
      )}
      {summary.error !== null && (
        <InlineNotice testId="usage-error" tone="error">
          {humanizeApiError(summary.error, t)}
        </InlineNotice>
      )}
      {data !== null && (
        <UsageBody
          data={data}
          days={days}
          isStale={summary.isLoading}
          isFeaturesAll={isFeaturesAll}
          onToggleFeatures={() => setIsFeaturesAll((current) => !current)}
        />
      )}
      <UsageLogs
        onShowOnly={setLoginId}
        filter={filter}
        writeFeatures={(recording.data?.features ?? [])
          .filter((feature) => feature.group === "write")
          .map((feature) => feature.key)}
        canSeeAccess={canEdit}
        tables={
          data === null
            ? null
            : {
                people: data.people,
                bundles: data.bundles,
                today: data.daily.at(-1)?.day ?? "",
                isStale: summary.isLoading,
              }
        }
      />

      {isExportOpen && (
        <UsageExportModal onClose={() => setIsExportOpen(false)} />
      )}
      {isRecordingOpen && recording.data !== null && (
        <UsageRecordingModal
          recording={recording.data}
          canEdit={canEdit}
          onClose={() => setIsRecordingOpen(false)}
          onSaved={() => {
            setIsRecordingOpen(false);
            // 꺼짐은 기능 그림(is_off)에도 걸린다 - 둘 다 다시 읽는다
            recording.reload();
            summary.reload();
          }}
        />
      )}
      {tip.node}
    </section>
  );
}

interface UsageBodyProps {
  data: UsageSummary;
  days: UsageDays;
  /** 거름을 바꿔 다시 받는 중 - 지난 숫자를 흐리게 둔다 */
  isStale: boolean;
  isFeaturesAll: boolean;
  onToggleFeatures: () => void;
}

/** 숫자 여섯과 그림 둘 - 패널의 세로 흐름에 그대로 끼도록 조각으로 돌려준다 */
function UsageBody({
  data,
  days,
  isStale,
  isFeaturesAll,
  onToggleFeatures,
}: UsageBodyProps) {
  const { t } = useI18n();
  const stale = isStale ? "" : undefined;
  return (
    <>
      <div
        className="adm-usage-kpis"
        data-stale={stale}
        data-testid="usage-kpis"
      >
        {data.kpis.map((kpi) => {
          const delta = formatDelta(kpi.value, kpi.previous);
          const Icon = KPI_ICONS[kpi.key];
          const isBad = WORSE_WHEN_UP.has(kpi.key) && kpi.value > 0;
          return (
            <div
              key={kpi.key}
              className="adm-usage-kpi"
              data-testid={`usage-kpi-${kpi.key}`}
            >
              <span
                className="adm-usage-kpi-icon"
                data-bad={isBad ? "" : undefined}
                aria-hidden
              >
                <Icon size={16} strokeWidth={1.75} />
              </span>
              <span className="adm-usage-kpi-label">
                {t(`usage.kpi.${kpi.key}`)}
              </span>
              <span className="adm-usage-kpi-value">
                {formatCount(kpi.value)}
              </span>
              <span
                className="adm-usage-kpi-delta"
                data-trend={delta.trend}
                data-bad={
                  WORSE_WHEN_UP.has(kpi.key) && delta.trend === "up"
                    ? ""
                    : undefined
                }
                data-testid={`usage-kpi-${kpi.key}-delta`}
              >
                {t("usage.kpi.delta", { delta: delta.text, days })}
              </span>
            </div>
          );
        })}
      </div>
      <div
        className="adm-usage-charts"
        data-stale={stale}
        data-testid="usage-body"
      >
        <DailyChart daily={data.daily} />
        <FeatureChart
          features={data.features}
          isAll={isFeaturesAll}
          onToggleAll={onToggleFeatures}
        />
      </div>
    </>
  );
}
