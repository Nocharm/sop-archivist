// 관리 > Usage - 누가 · 어느 기능을 얼마나 썼는지(요청 기록 집계). 거름(기간 · 묶음 · 사람) → 숫자 여섯 → 일별 · 기능별 그림 → 사람 · 묶음 표 → 기록 탭 둘(오류 · 느림, 쓰기). 수 · 꺼짐은 서버 값을 그린다.
"use client";

import { CirclePause, Settings2 } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { DailyChart, FeatureChart } from "@/components/admin/usage-charts";
import { UsageLogs } from "@/components/admin/usage-logs";
import { UsageRecordingModal } from "@/components/admin/usage-recording-modal";
import { BundlesTable, PeopleTable } from "@/components/admin/usage-tables";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { Select, type SelectOption } from "@/components/ui/select";
import { hasPermission } from "@/lib/access";
import { formatCount, translateOrRaw } from "@/lib/admin-format";
import { getRecording, getUsageSummary, type UsageDays, type UsageKpi, type UsageSummary } from "@/lib/api-usage";
import { humanizeApiError } from "@/lib/api-errors";
import { formatKstShort } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";
import { BUTTON_SECONDARY } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";
import { countOffItems, formatDelta, getOffItemLabelKey, listOffItems } from "@/lib/usage-model";

const PERIODS: readonly UsageDays[] = [7, 30, 90];
const DEFAULT_DAYS: UsageDays = 7; // 서버 기본값과 같다
// 늘면 나쁜 숫자 - 지난 기간보다 늘었으면 위험 색
const WORSE_WHEN_UP: ReadonlySet<UsageKpi["key"]> = new Set(["errors", "slow"]);

/** 고른 값이 응답 목록에 없어도(그 사람 · 묶음으로 좁혀 다른 쪽 목록이 줄었을 때) 고른 칸은 남긴다 */
function keepSelected(options: SelectOption<string>[], value: string): SelectOption<string>[] {
  if (value === "" || options.some((option) => option.value === value)) return options;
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
  const summary = useLoaded(
    (signal) => getUsageSummary(days, { bundleId: bundleId === "" ? undefined : Number(bundleId), loginId: loginId === "" ? undefined : loginId }, signal),
    `${days}|${bundleId}|${loginId}`,
  );
  const recording = useLoaded(getRecording);
  const tip = useDelegatedTip();

  const data = summary.data;
  const offItems = recording.data ? listOffItems(recording.data) : [];
  const offCount = recording.data ? countOffItems(recording.data) : 0;
  const describeOffItem = (key: string) => translateOrRaw(t, getOffItemLabelKey(key), key);

  const bundleOptions = keepSelected(
    [
      { value: "", label: t("usage.bundle.all") },
      ...(data?.bundles ?? []).map((bundle) => ({
        value: String(bundle.bundle_id),
        label: bundle.is_deleted
          ? t("usage.bundle.deletedOption", { id: bundle.bundle_id })
          : (bundle.title ?? t("usage.bundle.hiddenOption", { id: bundle.bundle_id })),
      })),
    ],
    bundleId,
  );
  const personOptions = keepSelected(
    [{ value: "", label: t("usage.person.all") }, ...(data?.people ?? []).map((person) => ({ value: person.login_id, label: person.name || person.login_id }))],
    loginId,
  );

  return (
    <section data-testid="usage-panel" className="space-y-4" {...tip.handlers}>
      <div className="flex items-center justify-between gap-3">
        <PanelTitle title={t("admin.tab.usage")} info={t("usage.intro")} testId="usage-info" />
        <button type="button" className={BUTTON_SECONDARY} data-testid="usage-recording-open" disabled={recording.data === null} onClick={() => setIsRecordingOpen(true)}>
          <Settings2 size={16} strokeWidth={1.5} aria-hidden />
          {t("usage.recording.open")}
          {offCount > 0 && <span className="adm-c">· {t("usage.recording.offCount", { n: offCount })}</span>}
        </button>
      </div>

      {offItems.length > 0 && (
        <div className="adm-usage-band" role="status" data-testid="usage-off-band">
          <CirclePause size={16} strokeWidth={1.5} className="adm-usage-band-icon" aria-hidden />
          <span>
            {t("usage.off.band", {
              items: offItems.map((item) => t("usage.off.item", { name: describeOffItem(item.key), day: formatKstShort(item.since).slice(0, 5) })).join(" · "),
            })}
          </span>
        </div>
      )}
      {recording.error !== null && (
        <InlineNotice testId="usage-recording-load-error" tone="error">
          {humanizeApiError(recording.error, t)}
        </InlineNotice>
      )}

      <div className="adm-usage-filters">
        <div className="adm-pills" role="group" aria-label={t("usage.period")} data-testid="usage-days">
          {PERIODS.map((period) => (
            <button key={period} type="button" className="adm-pill" aria-pressed={days === period} data-testid={`usage-days-${period}`} onClick={() => setDays(period)}>
              {t("usage.days", { days: period })}
            </button>
          ))}
        </div>
        <Select testId="usage-bundle" ariaLabel={t("usage.bundle")} value={bundleId} options={bundleOptions} width={220} onChange={setBundleId} />
        <Select testId="usage-person" ariaLabel={t("usage.person")} value={loginId} options={personOptions} width={200} onChange={setLoginId} />
      </div>

      {summary.error !== null && (
        <InlineNotice testId="usage-error" tone="error">
          {humanizeApiError(summary.error, t)}
        </InlineNotice>
      )}
      {data !== null && <UsageBody data={data} days={days} isStale={summary.isLoading} />}
      <UsageLogs
        filter={{ bundleId: bundleId === "" ? undefined : Number(bundleId), loginId: loginId === "" ? undefined : loginId }}
        writeFeatures={(recording.data?.features ?? []).filter((feature) => feature.group === "write").map((feature) => feature.key)}
        canSeeAccess={canEdit}
      />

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
}

function UsageBody({ data, days, isStale }: UsageBodyProps) {
  const { t } = useI18n();
  const today = data.daily.at(-1)?.day ?? "";
  return (
    <div className="adm-usage-body" data-stale={isStale ? "" : undefined} data-testid="usage-body">
      <div className="adm-usage-kpis" data-testid="usage-kpis">
        {data.kpis.map((kpi) => {
          const delta = formatDelta(kpi.value, kpi.previous);
          return (
            <div key={kpi.key} className="adm-usage-kpi" data-testid={`usage-kpi-${kpi.key}`}>
              <span className="adm-usage-kpi-label">{t(`usage.kpi.${kpi.key}`)}</span>
              <span className="adm-usage-kpi-value">{formatCount(kpi.value)}</span>
              <span
                className="adm-usage-kpi-delta"
                data-trend={delta.trend}
                data-bad={WORSE_WHEN_UP.has(kpi.key) && delta.trend === "up" ? "" : undefined}
                data-testid={`usage-kpi-${kpi.key}-delta`}
              >
                {t("usage.kpi.delta", { delta: delta.text, days })}
              </span>
            </div>
          );
        })}
      </div>
      <div className="adm-usage-charts">
        <DailyChart daily={data.daily} />
        <FeatureChart features={data.features} />
      </div>
      <PeopleTable people={data.people} today={today} />
      <BundlesTable bundles={data.bundles} />
    </div>
  );
}
