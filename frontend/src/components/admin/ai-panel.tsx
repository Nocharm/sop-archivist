// 관리 > AI - 사내 AI 연결 테스트(ping)와 일별 사용량. AI 꺼짐(503)·상류 오류(502)는 사람 말 문구로만 보여 준다(주소·토큰·원문 상태 코드 비노출).
"use client";

import { Bot, Loader2, Zap } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { DataList, ListViewToggle, type DataColumn } from "@/components/ui/data-list";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { PanelTitle } from "@/components/admin/panel-title";
import { formatCount } from "@/lib/admin-format";
import { getAiUsage, pingAi, pingEmbed, type AiPing, type AiUsageDay, type EmbedPing } from "@/lib/api";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";
import { useListView } from "@/lib/use-list-view";
import { useLoaded } from "@/lib/use-loaded";

// 사용량 조회 기간 선택지(일) - 서버 범위(1~365) 안에서 고른다
const USAGE_DAY_OPTIONS = [7, 30, 90];
const LIST_KEY = "admin-ai-usage";
const DEFAULT_USAGE_DAYS = 30;

function sumUsage(days: readonly AiUsageDay[], key: "calls" | "failed" | "prompt_tokens" | "completion_tokens"): number {
  return days.reduce((sum, day) => sum + day[key], 0);
}

type PingResult = { kind: "ok"; ping: AiPing } | { kind: "error"; error: unknown };

function PingOutcome({ result }: { result: PingResult }) {
  const { t } = useI18n();
  if (result.kind === "error") {
    return (
      <InlineNotice testId="ai-ping-result" tone="error">
        {humanizeApiError(result.error, t)}
      </InlineNotice>
    );
  }
  return (
    <InlineNotice testId="ai-ping-result" tone="info">
      <p>{t("ai.ping.connected", { model: result.ping.model, ms: result.ping.latency_ms })}</p>
      <p className="text-ink-2">{result.ping.reply_ok ? t("ai.ping.replyOk") : t("ai.ping.replyOff")}</p>
    </InlineNotice>
  );
}

type EmbedResult = { kind: "ok"; ping: EmbedPing } | { kind: "error"; error: unknown };

/** 임베딩 서버(뜻으로 찾기) 연결 확인 - 채팅 AI와 다른 서버라 단추도 결과도 따로 */
function EmbedPingRow() {
  const { t } = useI18n();
  const [isPinging, setIsPinging] = useState(false);
  const [result, setResult] = useState<EmbedResult | null>(null);
  const handlePing = async () => {
    setIsPinging(true);
    setResult(null);
    try {
      setResult({ kind: "ok", ping: await pingEmbed() });
    } catch (err) {
      setResult({ kind: "error", error: err });
    } finally {
      setIsPinging(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button type="button" data-testid="embed-ping" className={BUTTON_SECONDARY} disabled={isPinging} onClick={() => void handlePing()}>
          {isPinging ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" /> : <Zap size={16} strokeWidth={1.5} />}
          {isPinging ? t("ai.pinging") : t("ai.embedPingRun")}
        </button>
        <p className="text-sm text-ink-3">{t("ai.embedPing.hint")}</p>
      </div>
      {result !== null && (
        <InlineNotice testId="embed-ping-result" tone={result.kind === "ok" ? "info" : "error"}>
          {result.kind === "ok" ? t("ai.ping.connected", { model: result.ping.model, ms: result.ping.latency_ms }) : humanizeApiError(result.error, t)}
        </InlineNotice>
      )}
    </div>
  );
}

export function AiPanel() {
  const { t } = useI18n();
  const [days, setDays] = useState(DEFAULT_USAGE_DAYS);
  const usage = useLoaded(() => getAiUsage(days), String(days));
  const view = useListView(LIST_KEY);
  const countColumn = (key: "calls" | "failed" | "prompt_tokens" | "completion_tokens", label: string): DataColumn<AiUsageDay> => ({
    key,
    header: label,
    align: "end",
    cell: (day) => formatCount(day[key]),
  });
  const usageColumns: DataColumn<AiUsageDay>[] = [
    { key: "date", header: t("ai.usage.column.date"), card: "title", nowrap: true, cell: (day) => <span className="tabular-nums">{day.date}</span> },
    countColumn("calls", t("ai.usage.column.calls")),
    countColumn("failed", t("ai.usage.column.failed")),
    countColumn("prompt_tokens", t("ai.usage.column.prompt")),
    countColumn("completion_tokens", t("ai.usage.column.completion")),
  ];
  const [isPinging, setIsPinging] = useState(false);
  const [pingResult, setPingResult] = useState<PingResult | null>(null);

  const handlePing = async () => {
    setIsPinging(true);
    setPingResult(null);
    try {
      setPingResult({ kind: "ok", ping: await pingAi() });
    } catch (err) {
      setPingResult({ kind: "error", error: err });
    } finally {
      setIsPinging(false);
    }
  };

  return (
    <section data-testid="ai-panel" className="space-y-6">
      <PanelTitle title={t("admin.tab.ai")} info={t("ai.intro")} testId="ai-info" />

      <div className="space-y-3">
        {/* 아래 임베딩 단추처럼 무엇을 시험하는지 한 줄(사용자 결정 2026-12-11 Q6) */}
        <div className="flex items-center gap-3">
          <button type="button" data-testid="ai-ping" className={BUTTON_PRIMARY} disabled={isPinging} onClick={() => void handlePing()}>
            {isPinging ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" /> : <Zap size={16} strokeWidth={1.5} />}
            {isPinging ? t("ai.pinging") : t("ai.pingRun")}
          </button>
          <p className="text-sm text-ink-3" data-testid="ai-ping-hint">{t("ai.ping.hint")}</p>
        </div>
        {pingResult !== null && <PingOutcome result={pingResult} />}
      </div>
      <EmbedPingRow />

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="shrink-0 text-sm font-semibold text-ink">{t("ai.usage.title")}</h3>
          <div className="flex items-center gap-2">
            <Select
              testId="ai-usage-days"
              ariaLabel={t("ai.usage.range")}
              value={String(days)}
              options={USAGE_DAY_OPTIONS.map((option) => ({ value: String(option), label: t("ai.usage.days", { days: option }) }))}
              onChange={(next) => setDays(Number(next))}
            />
            <ListViewToggle listKey={LIST_KEY} view={view} testId="ai-usage-view" isEmpty={usage.data?.length === 0} />
          </div>
        </div>
        {usage.error !== null && (
          <InlineNotice testId="ai-usage-error" tone="error">
            {humanizeApiError(usage.error, t)}
          </InlineNotice>
        )}
        {usage.data !== null && usage.data.length === 0 && (
          <EmptyState icon={Bot} testId="ai-usage-empty" title={t("ai.usage.empty")} compact />
        )}
        {usage.data !== null && usage.data.length > 0 && (
          <p className="adm-note" data-testid="ai-usage-total">
            {t("ai.usage.total", {
              calls: formatCount(sumUsage(usage.data, "calls")),
              failed: formatCount(sumUsage(usage.data, "failed")),
              prompt: formatCount(sumUsage(usage.data, "prompt_tokens")),
              completion: formatCount(sumUsage(usage.data, "completion_tokens")),
            })}
          </p>
        )}
        {usage.data !== null && usage.data.length > 0 && (
          <DataList
            view={view}
            rows={usage.data}
            columns={usageColumns}
            getRowKey={(day) => day.date}
            testId="ai-usage-table"
            rowTestId={(day) => `ai-usage-row-${day.date}`}
            cardMinWidth={260}
            framed
          />
        )}
      </div>
    </section>
  );
}
