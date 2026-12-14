// 관리 > AI의 모델 판 - 기능별 모델 고르기 · env에 등록된 모델 켜고 끄기와 보일 이름 · 임베딩 상태. 목록은 서버 env에만 있고 여기서는 켜짐 · 이름 · 기능별 지정만 바꾼다.
// 판정(쓸 모델 · 끄기 거절 · 이름 겹침 · 상태)은 서버(app/ai_models.py) 한 곳 - 화면은 받은 값을 그리고 거절은 humanizeApiError 문구로 보인다.
"use client";

import { Loader2, Zap } from "lucide-react";
import { useState } from "react";

import { formatModelId, formatModelLabel, ModelStatus } from "@/components/ai-model-status";
import { InlineNotice } from "@/components/inline-notice";
import { Checkbox } from "@/components/ui/checkbox";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EditText } from "@/components/ui/edit-field";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  AI_MODEL_NAME_MAX,
  pingAi,
  setAiFeatureModel,
  setAiModelEnabled,
  setAiModelName,
  type AiFeature,
  type AiFeatureKey,
  type AiModel,
  type AiModels,
  type AiPing,
} from "@/lib/api";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { BUTTON_SECONDARY } from "@/lib/ui-classes";

/** 기본 모델로 두기 - Select 값(빈 값) */
const USE_DEFAULT = "";

export type PingResult = { kind: "ok"; ping: AiPing } | { kind: "error"; error: unknown };

export function PingOutcome({ result, testId }: { result: PingResult; testId: string }) {
  const { t } = useI18n();
  if (result.kind === "error") {
    return (
      <InlineNotice testId={testId} tone="error">
        {humanizeApiError(result.error, t)}
      </InlineNotice>
    );
  }
  return (
    <InlineNotice testId={testId} tone="info">
      <p>{t("ai.ping.connected", { model: result.ping.model, ms: result.ping.latency_ms })}</p>
      <p className="text-ink-2">{result.ping.reply_ok ? t("ai.ping.replyOk") : t("ai.ping.replyOff")}</p>
    </InlineNotice>
  );
}

function isMultiEndpoint(models: readonly AiModel[]): boolean {
  return new Set(models.map((model) => model.endpoint)).size > 1;
}

function findLabel(data: AiModels, selector: string): string {
  const model = data.models.find((item) => item.selector === selector);
  return model ? formatModelLabel(model, isMultiEndpoint(data.models)) : selector;
}

type FeatureNote = { feature: AiFeatureKey; kind: "error"; error: unknown } | { feature: AiFeatureKey; kind: "replyOff" };

/** 기능마다 쓸 모델 - 고르면 서버가 그 모델로 한 번 ping 하고, 답하지 않으면 저장하지 않는다 */
function FeaturesTable({ data, onChanged }: { data: AiModels; onChanged: () => void }) {
  const { t } = useI18n();
  const [savingFeature, setSavingFeature] = useState<AiFeatureKey | null>(null);
  const [note, setNote] = useState<FeatureNote | null>(null);
  const isMulti = isMultiEndpoint(data.models);
  const options = [
    // AI를 설정하지 않은 서버는 기본 모델이 빈 값
    { value: USE_DEFAULT, label: data.default === "" ? t("ai.features.noDefault") : t("ai.features.useDefault", { model: findLabel(data, data.default) }) },
    ...data.models.filter((model) => model.is_enabled).map((model) => ({ value: model.selector, label: formatModelLabel(model, isMulti) })),
  ];

  const handleChange = async (feature: AiFeatureKey, value: string) => {
    setSavingFeature(feature);
    setNote(null);
    try {
      const saved = await setAiFeatureModel(feature, value === USE_DEFAULT ? null : value);
      if (!saved.reply_ok) setNote({ feature, kind: "replyOff" });
      onChanged();
    } catch (err) {
      setNote({ feature, kind: "error", error: err });
    } finally {
      setSavingFeature(null);
    }
  };

  const columns: DataColumn<AiFeature>[] = [
    { key: "feature", header: t("ai.features.col.feature"), card: "title", nowrap: true, cell: (row) => <span className="font-medium text-ink">{t(`ai.feature.${row.feature}`)}</span> },
    {
      key: "model",
      header: t("ai.features.col.model"),
      grow: true,
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <Select
              testId={`ai-feature-model-${row.feature}`}
              ariaLabel={t("ai.features.pickLabel", { feature: t(`ai.feature.${row.feature}`) })}
              size="sm"
              value={row.is_missing || row.assigned === null ? USE_DEFAULT : row.assigned}
              options={options}
              disabled={savingFeature !== null || !data.enabled}
              onChange={(next) => void handleChange(row.feature, next)}
            />
            {savingFeature === row.feature && (
              <span className="inline-flex items-center gap-1 text-xs text-ink-3" data-testid={`ai-feature-saving-${row.feature}`}>
                <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
                {t("ai.features.saving")}
              </span>
            )}
          </div>
          {row.is_missing && row.assigned !== null && (
            <p className="text-xs text-warn" data-testid={`ai-feature-missing-${row.feature}`}>
              {t("ai.features.missing", { model: row.assigned })}
            </p>
          )}
          {note?.feature === row.feature && (
            <p className={`text-xs ${note.kind === "error" ? "text-danger" : "text-warn"}`} data-testid={`ai-feature-note-${row.feature}`} role={note.kind === "error" ? "alert" : "status"}>
              {note.kind === "error" ? humanizeApiError(note.error, t) : t("ai.features.replyOff")}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: t("ai.models.col.status"),
      nowrap: true,
      cell: (row) => {
        const model = data.models.find((item) => item.selector === row.effective);
        return model ? <ModelStatus status={model.status} testId={`ai-feature-status-${row.feature}`} /> : null;
      },
    },
  ];

  return (
    <DataList
      view="table"
      rows={data.features}
      columns={columns}
      getRowKey={(row) => row.feature}
      testId="ai-features-table"
      rowTestId={(row) => `ai-feature-${row.feature}`}
      framed
    />
  );
}

/** env에 등록된 채팅 모델 - 켜고 끄기 · 보일 이름 · 하나씩 연결 테스트 */
function ModelsTable({ data, onChanged }: { data: AiModels; onChanged: () => void }) {
  const { t } = useI18n();
  const [busySelector, setBusySelector] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<unknown>(null);
  const [nameError, setNameError] = useState<{ selector: string; error: unknown } | null>(null);
  const [pingingSelector, setPingingSelector] = useState<string | null>(null);
  const [ping, setPing] = useState<PingResult | null>(null);
  const isMulti = isMultiEndpoint(data.models);
  const featureNames = (keys: readonly AiFeatureKey[]) => keys.map((key) => t(`ai.feature.${key}`)).join(", ");

  const handleSwitch = async (model: AiModel, next: boolean) => {
    setBusySelector(model.selector);
    setSwitchError(null);
    try {
      await setAiModelEnabled(model.selector, next);
      onChanged();
    } catch (err) {
      setSwitchError(err);
    } finally {
      setBusySelector(null);
    }
  };

  // 빈 칸으로 떠나면 이름을 지운다(서버 · 다른 화면이 "서버 / 모델"로 돌아간다). 거절되면 칸이 저장된 이름으로 돌아가고 그 줄 아래에 까닭
  const handleName = async (model: AiModel, next: string): Promise<boolean> => {
    setNameError(null);
    try {
      await setAiModelName(model.selector, next === "" ? null : next);
      onChanged();
      return true;
    } catch (err) {
      setNameError({ selector: model.selector, error: err });
      return false;
    }
  };

  const handlePing = async (model: AiModel) => {
    setBusySelector(model.selector);
    setPingingSelector(model.selector);
    setPing(null);
    try {
      setPing({ kind: "ok", ping: await pingAi(model.selector) });
    } catch (err) {
      setPing({ kind: "error", error: err });
    } finally {
      setBusySelector(null);
      setPingingSelector(null);
      onChanged();
    }
  };

  const columns: DataColumn<AiModel>[] = [
    {
      key: "enabled",
      header: t("ai.models.col.enabled"),
      cell: (row) => {
        const isInUse = row.used_by.length > 0 && row.is_enabled;
        const box = (
          <Checkbox
            testId={`ai-model-enabled-${row.selector}`}
            ariaLabel={t("ai.models.enableLabel", { model: formatModelLabel(row, isMulti) })}
            checked={row.is_enabled}
            disabled={isInUse || busySelector !== null}
            onChange={(next) => void handleSwitch(row, next)}
          />
        );
        return isInUse ? <Tooltip label={t("ai.models.inUseTip", { features: featureNames(row.used_by) })}>{box}</Tooltip> : box;
      },
    },
    {
      key: "model",
      header: t("ai.models.col.model"),
      card: "title",
      className: "align-middle", // 제목 칸(dl-title)은 위에 붙는데, 둘째 줄이 없는 줄에서도 켜짐 · 상태와 가운데를 맞춘다
      // 이름 칸은 폭 단계마다 고정 폭(styles/admin.css .adm-model-name) - 긴 "서버 / 모델"이 표를 밀지 않고 둘째 줄에서 말줄임 + 툴팁
      cell: (row) => {
        const modelId = formatModelId(row, isMulti);
        return (
          <span className="flex min-w-0 flex-col gap-0.5" data-testid={`ai-model-name-${row.selector}`} data-named={row.display_name === null ? undefined : ""}>
            <span className="flex min-w-0 items-center gap-2">
              <EditText
                value={row.display_name ?? ""}
                testId={`ai-model-name-input-${row.selector}`}
                className="adm-model-name"
                placeholder={modelId}
                ariaLabel={t("ai.models.nameLabel", { model: modelId })}
                maxLength={AI_MODEL_NAME_MAX}
                onCommit={(next) => handleName(row, next)}
              />
              {row.selector === data.default && <span className="tag">{t("ai.models.default")}</span>}
            </span>
            {row.display_name !== null && (
              <Tooltip label={modelId} whenClipped>
                <span className="adm-model-id" data-clip="" data-testid={`ai-model-id-${row.selector}`}>{modelId}</span>
              </Tooltip>
            )}
            {nameError?.selector === row.selector && (
              <p className="text-xs text-danger" data-testid={`ai-model-name-error-${row.selector}`} role="alert">
                {humanizeApiError(nameError.error, t)}
              </p>
            )}
          </span>
        );
      },
    },
    { key: "usedBy", header: t("ai.models.col.usedBy"), grow: true, cell: (row) => <span className="text-ink-2">{row.used_by.length > 0 ? featureNames(row.used_by) : "—"}</span> },
    { key: "status", header: t("ai.models.col.status"), nowrap: true, cell: (row) => <ModelStatus status={row.status} testId={`ai-model-status-${row.selector}`} /> },
    {
      key: "test",
      header: "",
      align: "end",
      cell: (row) => (
        <button type="button" className={BUTTON_SECONDARY} data-testid={`ai-model-test-${row.selector}`} disabled={busySelector !== null || !data.enabled} onClick={() => void handlePing(row)}>
          {pingingSelector === row.selector ? <Loader2 size={14} strokeWidth={1.5} className="animate-spin" /> : <Zap size={14} strokeWidth={1.5} />}
          {t("ai.models.test")}
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <DataList
        view="table"
        rows={data.models}
        columns={columns}
        getRowKey={(row) => row.selector}
        testId="ai-models-table"
        rowTestId={(row) => `ai-model-${row.selector}`}
        framed
      />
      {switchError !== null && (
        <InlineNotice testId="ai-model-switch-error" tone="error">
          {humanizeApiError(switchError, t)}
        </InlineNotice>
      )}
      {ping !== null && <PingOutcome result={ping} testId="ai-model-test-result" />}
    </div>
  );
}

/** 임베딩(뜻으로 찾기) - 모델 하나를 env로만 정한다. 고르지 않고 상태만 */
export function EmbedStatus({ data }: { data: AiModels }) {
  const { t } = useI18n();
  if (data.embed === null) return <p className="text-sm text-ink-3" data-testid="ai-embed-off">{t("ai.embed.off")}</p>;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="ai-embed">
      <span className="font-mono text-ink">{data.embed.model}</span>
      <ModelStatus status={data.embed.status} testId="ai-embed-status" />
    </p>
  );
}

interface AiModelsSectionProps {
  data: AiModels | null;
  error: unknown;
  onChanged: () => void;
}

/** 기능별 모델 · 모델 목록. 불러오기 실패는 이 판만 알리고(사용량 · 연결 테스트는 그대로) */
export function AiModelsSection({ data, error, onChanged }: AiModelsSectionProps) {
  const { t } = useI18n();
  return (
    <>
      {error !== null && (
        <InlineNotice testId="ai-models-error" tone="error">
          {humanizeApiError(error, t)}
        </InlineNotice>
      )}
      {data !== null && !data.enabled && (
        <InlineNotice testId="ai-models-off" tone="info">
          {t("ai.models.off")}
        </InlineNotice>
      )}
      {data !== null && (
        <>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink">{t("ai.features.title")}</h3>
            <p className="text-sm text-ink-3">{t("ai.features.hint")}</p>
            <FeaturesTable data={data} onChanged={onChanged} />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink">{t("ai.models.title")}</h3>
            <p className="text-sm text-ink-3">{t("ai.models.hint")}</p>
            <ModelsTable data={data} onChanged={onChanged} />
          </div>
        </>
      )}
    </>
  );
}

