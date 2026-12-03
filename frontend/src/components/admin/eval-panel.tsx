// 관리 > 추천 점검 - 확정 매핑이 있는 묶음(씨앗 포함)을 골라 Run을 누르면 섹션 추천이 얼마나 맞히는지 숫자만 남긴다(`reference.manage`,
// N13-R8). 글자 겹침 칸은 바로, AI 칸은 AI가 켜져 있을 때 뒤에서 돈다(상단 바에 진행) - 그 작업이 쌓이거나 끝나면 목록을 다시 읽는다.
// 숫자 · 상태는 서버가 센 값을 그린다(비율 글자만 여기서).
"use client";

import { Gauge, Play } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { Checkbox } from "@/components/ui/checkbox";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { getEval, runEval, type EvalBundle, type EvalRun } from "@/lib/api-seeds";
import { useI18n } from "@/lib/i18n";
import { formatOriginShares, formatRunShares, formatShare } from "@/lib/seeds-model";
import { pokeAiJobs, useAiKindSignature } from "@/lib/use-ai-jobs";
import { useLoaded } from "@/lib/use-loaded";

export function EvalPanel() {
  const { t } = useI18n();
  // AI 칸 덩이가 끝나면 지문이 바뀌어 다시 읽는다(화면은 타이머를 두지 않는다)
  const signature = useAiKindSignature("rank_eval");
  const loaded = useLoaded((signal) => getEval(signal), signature);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [isRunning, setIsRunning] = useState(false);
  const data = loaded.data;
  const bundles = data?.bundles ?? null;

  function toggle(bundleId: number, next: boolean) {
    setPicked((prev) => {
      const out = new Set(prev);
      if (next) out.add(bundleId);
      else out.delete(bundleId);
      return out;
    });
  }

  async function handleRun() {
    const ids = (bundles ?? []).map((bundle) => bundle.id).filter((id) => picked.has(id));
    if (ids.length === 0 || isRunning) return;
    setIsRunning(true);
    try {
      const out = await runEval(ids);
      showToast(out.ai_enabled ? t("admin.eval.aiQueued") : t("admin.eval.ran", { n: ids.length }));
      if (out.ai_enabled) pokeAiJobs();
      loaded.reload(); // 응답과 같은 목록이지만 한 길(useLoaded)로 그린다
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsRunning(false);
    }
  }

  function renderRunCell(bundle: EvalBundle, key: "top1" | "top3" | "doc1") {
    const [now, prev] = bundle.text_runs;
    return (
      <span className="grid" data-testid={`eval-row-${bundle.id}-${key}`} data-value={now?.[key] ?? ""}>
        <span className="tabular-nums">{formatRunShares(now)[key]}</span>
        {prev !== undefined && <span className="text-xs text-ink-3 tabular-nums">{t("admin.eval.prev", { value: formatRunShares(prev)[key] })}</span>}
      </span>
    );
  }

  function renderAiCell(bundle: EvalBundle) {
    const run: EvalRun | undefined = bundle.ai_runs[0];
    if (run === undefined) return <span className="text-ink-3">—</span>;
    if (run.state !== "done") {
      return (
        <span className="text-xs text-ink-3" data-testid={`eval-row-${bundle.id}-ai`} data-state={run.state}>
          {t(`admin.eval.state.${run.state}`)} · {formatShare(run.top1, run.n)}
        </span>
      );
    }
    return (
      <span className="tabular-nums" data-testid={`eval-row-${bundle.id}-ai`} data-state={run.state}>
        {formatShare(run.top1, run.n)}
      </span>
    );
  }

  const columns: DataColumn<EvalBundle>[] = [
    {
      key: "pick",
      header: "",
      nowrap: true,
      cell: (bundle) => <Checkbox checked={picked.has(bundle.id)} testId={`eval-row-${bundle.id}-pick`} ariaLabel={t("admin.eval.pick", { code: bundle.code })} onChange={(next) => toggle(bundle.id, next)} />,
    },
    {
      key: "bundle",
      header: t("admin.eval.colBundle"),
      card: "title",
      grow: true,
      minWidth: 200,
      cell: (bundle) => (
        <span className="grid">
          <span className="font-mono text-xs text-ink-3">
            {bundle.code}
            {bundle.is_seed && <span className="pill quiet ml-2">{t("admin.eval.seed")}</span>}
          </span>
          <span className="break-words">{bundle.title}</span>
        </span>
      ),
    },
    { key: "n", header: t("admin.eval.colN"), align: "end", nowrap: true, cell: (bundle) => <span className="tabular-nums" data-testid={`eval-row-${bundle.id}-n`}>{bundle.text_runs[0]?.n ?? "—"}</span> },
    { key: "top1", header: t("admin.eval.colTop1"), align: "end", nowrap: true, cell: (bundle) => renderRunCell(bundle, "top1") },
    { key: "top3", header: t("admin.eval.colTop3"), align: "end", nowrap: true, cell: (bundle) => renderRunCell(bundle, "top3") },
    { key: "doc1", header: t("admin.eval.colDoc1"), align: "end", nowrap: true, cell: (bundle) => renderRunCell(bundle, "doc1") },
    { key: "ai", header: t("admin.eval.colAi"), align: "end", nowrap: true, cell: renderAiCell },
    {
      key: "adoption",
      header: t("admin.eval.colAdoption"),
      nowrap: true,
      cell: (bundle) => <span className="tabular-nums text-xs" data-testid={`eval-row-${bundle.id}-adoption`}>{formatOriginShares(bundle.origins)}</span>,
    },
  ];

  return (
    <section data-testid="eval-panel" className="space-y-4">
      <PanelTitle title={t("admin.tab.eval")} info={t("admin.eval.hint")} testId="eval-info" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn pri" data-testid="eval-run" disabled={picked.size === 0 || isRunning} onClick={() => void handleRun()}>
          <Play size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.eval.run")}
        </button>
        <span className="text-xs text-ink-3">{t("admin.eval.numbersOnly")}</span>
      </div>
      {data !== null && !data.ai_enabled && (
        <InlineNotice testId="eval-ai-off" tone="info">
          {t("admin.eval.aiOff")}
        </InlineNotice>
      )}
      {loaded.error !== null && (
        <InlineNotice testId="eval-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {bundles !== null && bundles.length === 0 && <EmptyState icon={Gauge} testId="eval-empty" title={t("admin.eval.empty")} body={t("admin.eval.emptyBody")} compact />}
      {(bundles === null || bundles.length > 0) && loaded.error === null && (
        <DataList view="table" rows={bundles} columns={columns} getRowKey={(bundle) => bundle.id} testId="eval-table" rowTestId={(bundle) => `eval-row-${bundle.id}`} framed />
      )}
    </section>
  );
}
