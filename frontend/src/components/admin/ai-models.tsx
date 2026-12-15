// 관리 > AI의 모델 판 - 기능별 모델 고르기 · env에 등록된 모델 켜고 끄기(끈 쪽 · 까닭 · 지금 점검)와 보일 이름 · 켜짐 기록 · 임베딩 상태. 목록은 서버 env에만 있고 여기서는 켜짐 · 이름 · 기능별 지정만 바꾼다.
// 판정(부를 차례 · 대신 답할 모델 · 자동 끄기와 켜기 · 이름 겹침 · 상태)은 서버(app/ai_models.py) 한 곳 - 화면은 받은 값을 그리고 거절은 humanizeApiError 문구로 보인다.
"use client";

import { Activity, ArrowLeftRight, Loader2, Pencil, Power, Zap } from "lucide-react";
import { useState, type FocusEvent, type KeyboardEvent } from "react";

import { formatModelId, formatModelLabel, ModelStatus } from "@/components/ai-model-status";
import { InlineNotice } from "@/components/inline-notice";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EditText } from "@/components/ui/edit-field";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  AI_MODEL_NAME_MAX,
  checkAiModel,
  pingAi,
  setAiFeatureModel,
  setAiModelEnabled,
  setAiModelName,
  type AiActor,
  type AiFeature,
  type AiFeatureKey,
  type AiModel,
  type AiModelEvent,
  type AiModels,
  type AiPing,
} from "@/lib/api";
import { humanizeApiError } from "@/lib/api-errors";
import { formatKstShort, relativeAgo } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n-messages";
import { BUTTON_ICON, BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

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

/** 실패 코드의 화면 글(ai.error.<code>) - 모르는 코드는 코드 그대로 */
function describeCause(code: string, t: Translate): string {
  const key = `ai.error.${code}`;
  const text = t(key);
  return text === key ? code : text;
}

/** 켜거나 끈 관리자의 이름 - 한국어 화면은 한글 이름 먼저, 직원 명부에 없으면 로그인 ID */
function formatActor(actor: AiActor, lang: Lang): string {
  if (lang === "ko" && actor.korean_name) return actor.korean_name;
  return actor.name || actor.login_id;
}

function formatMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

type ModelState = "on" | "auto" | "admin";
const STATE_TONE: Record<ModelState, string> = { on: "confirmed", auto: "on_hold", admin: "excluded" }; // 상태 칩의 색 띠(.schip data-tone)

function readModelState(model: AiModel): ModelState {
  if (model.is_enabled) return "on";
  return model.off_by === "auto" ? "auto" : "admin";
}

type FeatureNote = { feature: AiFeatureKey; kind: "error"; error: unknown } | { feature: AiFeatureKey; kind: "replyOff" };

/** 기능마다 쓸 모델 - 고르면 서버가 그 모델로 한 번 ping 하고, 답하지 않으면 저장하지 않는다 */
function FeaturesTable({ data, onChanged }: { data: AiModels; onChanged: () => void }) {
  const { t } = useI18n();
  const [savingFeature, setSavingFeature] = useState<AiFeatureKey | null>(null);
  const [note, setNote] = useState<FeatureNote | null>(null);
  const isMulti = isMultiEndpoint(data.models);
  // 고를 수 있는 것은 켜진 모델 - 지금 지정이 꺼져 있으면 그것도 싣는다(지정은 그대로 남아 켜지면 돌아온다. 칸이 비어 보이지 않게)
  const listOptions = (row: AiFeature) => [
    // AI를 설정하지 않은 서버는 기본 모델이 빈 값
    { value: USE_DEFAULT, label: data.default === "" ? t("ai.features.noDefault") : t("ai.features.useDefault", { model: findLabel(data, data.default) }) },
    ...data.models
      .filter((model) => model.is_enabled || model.selector === row.assigned)
      .map((model) => ({ value: model.selector, label: model.is_enabled ? formatModelLabel(model, isMulti) : t("ai.features.offOption", { model: formatModelLabel(model, isMulti) }) })),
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
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <Select
              testId={`ai-feature-model-${row.feature}`}
              ariaLabel={t("ai.features.pickLabel", { feature: t(`ai.feature.${row.feature}`) })}
              size="sm"
              value={row.is_missing || row.assigned === null ? USE_DEFAULT : row.assigned}
              options={listOptions(row)}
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
      // 지금 실제로 답하는 모델 - 지정이 꺼져 있으면 다음 모델이 대신 답한다("지정은 A, 지금은 B")
      key: "now",
      header: t("ai.features.col.now"),
      grow: true,
      cell: (row) => {
        if (row.effective === "") {
          return (
            <p className="adm-switch-note" data-testid={`ai-feature-none-${row.feature}`}>
              {t("ai.features.none")}
            </p>
          );
        }
        const model = data.models.find((item) => item.selector === row.effective);
        return (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="ai-status">
              {model && <ModelStatus status={model.status} testId={`ai-feature-status-${row.feature}`} compact />}
              <span className="font-mono text-ink" data-testid={`ai-feature-now-${row.feature}`}>
                {findLabel(data, row.effective)}
              </span>
            </span>
            {row.is_switched && (
              <p className="adm-switch-note" data-testid={`ai-feature-switched-${row.feature}`}>
                <ArrowLeftRight size={12} strokeWidth={1.5} aria-hidden />
                {t("ai.features.switched", { wanted: findLabel(data, row.wanted), model: findLabel(data, row.effective) })}
              </p>
            )}
          </div>
        );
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
  const { t, lang } = useI18n();
  const [busySelector, setBusySelector] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<unknown>(null);
  const [nameError, setNameError] = useState<{ selector: string; error: unknown } | null>(null);
  // 이름 없는 줄에서 연필로 연 이름 칸 - 이름이 있는 줄은 늘 칸이다(이름 없는 줄은 예전처럼 실제 모델 글을 보인다)
  const [editingSelector, setEditingSelector] = useState<string | null>(null);
  const [pingingSelector, setPingingSelector] = useState<string | null>(null);
  const [ping, setPing] = useState<PingResult | null>(null);
  // 쓰는 모델을 끌 때 묻는 창 - 끄면 무엇이 대신 답하는지 먼저 보인다
  const [offTarget, setOffTarget] = useState<AiModel | null>(null);
  const [checkingSelector, setCheckingSelector] = useState<string | null>(null);
  const [checkNote, setCheckNote] = useState<{ kind: "on" | "stillOff"; model: string } | { kind: "error"; error: unknown } | null>(null);
  const isMulti = isMultiEndpoint(data.models);
  const featureNames = (keys: readonly AiFeatureKey[]) => keys.map((key) => t(`ai.feature.${key}`)).join(", ");
  const minutes = formatMinutes(data.health.interval_seconds);

  const describeAgo = (iso: string) => {
    const ago = relativeAgo(iso);
    if (ago === null) return "";
    return ago.unit === "now" ? t("ai.status.ago.now") : t(`ai.status.ago.${ago.unit}`, { n: ago.n });
  };

  // 지금 점검 - 자동으로 꺼진 모델을 다음 주기까지 기다리지 않고 바로 불러 본다. 답하면 서버가 그 자리에서 켠다
  const handleCheck = async (model: AiModel) => {
    setBusySelector(model.selector);
    setCheckingSelector(model.selector);
    setCheckNote(null);
    try {
      // 답했어도 그사이 다른 관리자가 껐으면 서버가 켜지 않는다 - 받은 상태대로 알린다
      const after = await checkAiModel(model.selector);
      const isOn = after.models.find((item) => item.selector === model.selector)?.is_enabled === true;
      setCheckNote({ kind: isOn ? "on" : "stillOff", model: formatModelLabel(model, isMulti) });
    } catch (err) {
      setCheckNote({ kind: "error", error: err });
    } finally {
      setBusySelector(null);
      setCheckingSelector(null);
      onChanged();
    }
  };

  // 쓰는 모델(지정 · 기본이거나 다른 모델 대신 답하는 중)을 끌 때만 먼저 묻는다 - 나머지는 바로
  const requestSwitch = (model: AiModel, next: boolean) => {
    if (!next && model.is_enabled && model.used_by.length + model.standing_in_for.length > 0) setOffTarget(model);
    else void handleSwitch(model, next);
  };

  const handleSwitch = async (model: AiModel, next: boolean) => {
    setOffTarget(null);
    setBusySelector(model.selector);
    setSwitchError(null);
    try {
      await setAiModelEnabled(model.selector, next);
      setNameError(null);
      onChanged();
    } catch (err) {
      setSwitchError(err);
    } finally {
      setBusySelector(null);
    }
  };

  // 빈 칸으로 떠나면 이름을 지운다(서버 · 다른 화면이 "서버 / 모델"로 돌아간다). 거절되면 칸이 저장된 이름으로 돌아가고 그 줄 아래에 까닭.
  // 이름 없는 줄에서 연 칸은 받을 때까지 열어 둔다 - 다시 받은 목록이 이름을 싣고 오면 이름 줄로 선다(닫았다 여는 깜빡임 없이)
  const handleName = async (model: AiModel, next: string): Promise<boolean> => {
    setNameError(null);
    try {
      await setAiModelName(model.selector, next === "" ? null : next);
      onChanged();
      return true;
    } catch (err) {
      setNameError({ selector: model.selector, error: err });
      setEditingSelector(null);
      return false;
    }
  };

  const clearRowError = (selector: string) => setNameError((current) => (current?.selector === selector ? null : current));

  // 빈 칸으로 떠나면 연 칸을 닫는다 - 글이 있으면 저장 중이라 둔다(handleName이 정한다)
  const handleNameBlur = (selector: string, event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    if (event.target instanceof HTMLInputElement && event.target.value.trim() === "") setEditingSelector((current) => (current === selector ? null : current));
  };

  // Esc - 고친 글은 칸이 먼저 되돌린다(keydown). 놓을 때 이 줄의 까닭을 걷고, 이름 없는 줄은 연 칸을 닫는다
  const handleNameKeyUp = (selector: string, event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    clearRowError(selector);
    setEditingSelector((current) => (current === selector ? null : current));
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
      cell: (row) => (
        <Checkbox
          testId={`ai-model-enabled-${row.selector}`}
          ariaLabel={t("ai.models.enableLabel", { model: formatModelLabel(row, isMulti) })}
          checked={row.is_enabled}
          disabled={busySelector !== null}
          onChange={(next) => requestSwitch(row, next)}
        />
      ),
    },
    {
      key: "model",
      header: t("ai.models.col.model"),
      card: "title",
      className: "align-middle", // 제목 칸(dl-title)은 위에 붙는데, 둘째 줄이 없는 줄에서도 켜짐 · 상태와 가운데를 맞춘다
      // 이름 없는 줄은 예전처럼 실제 모델 글(고를 수 있는 글, 잘리면 툴팁) + 줄에 올리거나 초점이 오면 연필. 이름이 있거나 연필로 연 줄은 이름 칸(EditText) + 그 아래 흐린 실제 모델.
      // 글 폭은 폭 단계마다 고정(styles/admin.css .adm-model-name · .adm-model-id) - 긴 "서버 / 모델"이 표를 밀지 않는다
      cell: (row) => {
        const modelId = formatModelId(row, isMulti);
        const isNamed = row.display_name !== null;
        const isEditing = isNamed || editingSelector === row.selector;
        const idText = (
          <Tooltip label={modelId} whenClipped>
            <span className="adm-model-id" data-clip="" data-main={isEditing ? undefined : ""} data-testid={`ai-model-id-${row.selector}`}>
              {modelId}
            </span>
          </Tooltip>
        );
        return (
          <span
            className="flex min-w-0 flex-col gap-0.5"
            data-testid={`ai-model-name-${row.selector}`}
            data-named={isNamed ? "" : undefined}
            onInput={() => clearRowError(row.selector)}
            onBlur={(event) => handleNameBlur(row.selector, event)}
            onKeyUp={(event) => handleNameKeyUp(row.selector, event)}
          >
            <span className="flex min-w-0 items-center gap-2">
              {isEditing ? (
                <EditText
                  value={row.display_name ?? ""}
                  testId={`ai-model-name-input-${row.selector}`}
                  className="adm-model-name"
                  placeholder={t("ai.models.namePlaceholder")}
                  ariaLabel={t("ai.models.nameLabel", { model: modelId })}
                  maxLength={AI_MODEL_NAME_MAX}
                  autoFocus={!isNamed}
                  onCommit={(next) => handleName(row, next)}
                />
              ) : (
                <>
                  {idText}
                  <Tooltip label={t("ai.models.rename")}>
                    <button
                      type="button"
                      className={`${BUTTON_ICON} adm-model-rename`}
                      aria-label={t("ai.models.nameLabel", { model: modelId })}
                      data-testid={`ai-model-rename-${row.selector}`}
                      onClick={() => {
                        clearRowError(row.selector);
                        setEditingSelector(row.selector);
                      }}
                    >
                      <Pencil size={13} strokeWidth={1.5} aria-hidden />
                    </button>
                  </Tooltip>
                </>
              )}
              {row.selector === data.default && <span className="tag">{t("ai.models.default")}</span>}
            </span>
            {isEditing && idText}
            {nameError?.selector === row.selector && (
              <p className="text-xs text-danger" data-testid={`ai-model-name-error-${row.selector}`} role="alert">
                {humanizeApiError(nameError.error, t)}
              </p>
            )}
          </span>
        );
      },
    },
    {
      key: "usedBy",
      header: t("ai.models.col.usedBy"),
      grow: true,
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5 text-ink-2">
          <span>{row.used_by.length > 0 ? featureNames(row.used_by) : "—"}</span>
          {row.standing_in_for.length > 0 && (
            <span className="adm-model-sub" data-testid={`ai-model-standing-${row.selector}`}>
              {t("ai.models.standingIn", { features: featureNames(row.standing_in_for) })}
            </span>
          )}
          {!row.is_enabled && row.used_by.length > 0 && (
            <span className="adm-model-sub" data-testid={`ai-model-kept-${row.selector}`}>
              {t("ai.models.keptAssignment")}
            </span>
          )}
        </div>
      ),
    },
    {
      // 켜짐 · 자동으로 꺼짐 · 관리자가 끔을 다른 칩으로 - 아래 줄에 까닭과 때, 켜진 모델은 호출 상태와 마지막 점검
      key: "status",
      header: t("ai.models.col.status"),
      nowrap: true, // 까닭 · 때 · 호출 상태가 줄마다 한 줄로(낱말마다 꺾이지 않게)
      cell: (row) => {
        const state = readModelState(row);
        const when = formatKstShort(row.state_at);
        return (
          <div className="flex min-w-0 flex-col items-start gap-0.5" data-testid={`ai-model-state-${row.selector}`} data-state={state}>
            <span className="schip" data-tone={STATE_TONE[state]} data-size="sm">
              {t(`ai.models.state.${state}`)}
            </span>
            {state === "auto" && (
              <>
                <span className="adm-model-sub">
                  {t("ai.models.autoCause", { cause: describeCause(row.off_cause ?? "", t), n: data.health.fail_threshold })}
                  {when !== "" && ` · ${when}`}
                </span>
                <span className="adm-model-sub">{data.health.is_running ? t("ai.models.autoRecheck", { min: minutes }) : t("ai.models.autoNoCheck")}</span>
              </>
            )}
            {state === "admin" && (
              <>
                {(row.state_by !== null || when !== "") && <span className="adm-model-sub">{[row.state_by === null ? "" : formatActor(row.state_by, lang), when].filter(Boolean).join(" · ")}</span>}
                <span className="adm-model-sub">{t("ai.models.adminOffNote")}</span>
              </>
            )}
            <ModelStatus status={row.status} testId={`ai-model-status-${row.selector}`} />
            {state === "on" && row.check !== null && (
              <span className="adm-model-sub" data-testid={`ai-model-check-${row.selector}`} data-ok={row.check.is_ok ? "" : undefined}>
                {row.check.is_ok
                  ? row.check.latency_ms === null
                    ? t("ai.models.checkSkipped", { ago: describeAgo(row.check.checked_at) })
                    : t("ai.models.checkOk", { ago: describeAgo(row.check.checked_at), s: (row.check.latency_ms / 1000).toFixed(1) })
                  : t("ai.models.checkFailed", { ago: describeAgo(row.check.checked_at), cause: describeCause(row.check.code, t) })}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "test",
      header: "",
      align: "end",
      cell: (row) =>
        row.off_by === "auto" ? (
          <button type="button" className={BUTTON_PRIMARY} data-testid={`ai-model-check-now-${row.selector}`} disabled={busySelector !== null || !data.enabled} onClick={() => void handleCheck(row)}>
            {checkingSelector === row.selector ? <Loader2 size={14} strokeWidth={1.5} className="animate-spin" /> : <Activity size={14} strokeWidth={1.5} />}
            {t("ai.models.checkNow")}
          </button>
        ) : (
          <button type="button" className={BUTTON_SECONDARY} data-testid={`ai-model-test-${row.selector}`} disabled={busySelector !== null || !data.enabled} onClick={() => void handlePing(row)}>
            {pingingSelector === row.selector ? <Loader2 size={14} strokeWidth={1.5} className="animate-spin" /> : <Zap size={14} strokeWidth={1.5} />}
            {t("ai.models.test")}
          </button>
        ),
    },
  ];

  const standIn = offTarget === null || offTarget.stand_in === "" ? null : findLabel(data, offTarget.stand_in);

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
      {checkNote !== null && (
        <InlineNotice testId="ai-model-check-result" tone={checkNote.kind === "error" ? "error" : "info"}>
          {checkNote.kind === "error" ? humanizeApiError(checkNote.error, t) : t(checkNote.kind === "on" ? "ai.models.checkedOn" : "ai.models.checkedStillOff", { model: checkNote.model })}
        </InlineNotice>
      )}
      {offTarget !== null && (
        <ConfirmModal
          title={t("ai.models.offConfirm.title", { model: formatModelLabel(offTarget, isMulti) })}
          summary={
            <>
              <p data-testid="ai-model-off-uses">{t("ai.models.offConfirm.uses", { features: featureNames([...offTarget.used_by, ...offTarget.standing_in_for]) })}</p>
              <p data-testid="ai-model-off-stand-in">{standIn === null ? t("ai.models.offConfirm.noStandIn") : t("ai.models.offConfirm.standIn", { model: standIn })}</p>
              <p>{t("ai.models.offConfirm.stays")}</p>
            </>
          }
          confirmLabel={t("ai.models.offConfirm.confirm")}
          confirmIcon={Power}
          danger
          busy={busySelector !== null}
          testId="ai-model-off"
          onConfirm={() => void handleSwitch(offTarget, false)}
          onClose={() => setOffTarget(null)}
        />
      )}
    </div>
  );
}

/** 켜짐 · 꺼짐 기록 - 바뀔 때만 한 줄(점검할 때마다가 아니다). 새것부터 */
function EventsList({ data }: { data: AiModels }) {
  const { t, lang } = useI18n();
  if (data.events.length === 0) {
    return (
      <p className="text-sm text-ink-3" data-testid="ai-events-empty">
        {t("ai.events.empty")}
      </p>
    );
  }
  const describe = (event: AiModelEvent) => {
    if (event.is_auto) return event.cause === "recovered" ? t("ai.events.recovered", { n: data.health.ok_threshold }) : t("ai.models.autoCause", { cause: describeCause(event.cause, t), n: data.health.fail_threshold });
    const who = event.by === null ? "" : formatActor(event.by, lang);
    return event.cause === "checked" ? [who, t("ai.events.checked")].filter(Boolean).join(" · ") : who;
  };
  return (
    <ul className="adm-events" data-testid="ai-events">
      {data.events.map((event, index) => (
        <li key={`${event.at}-${event.model}-${index}`} data-testid="ai-event" data-on={event.is_enabled ? "" : undefined} data-auto={event.is_auto ? "" : undefined}>
          <time className="tabular-nums text-ink-3">{formatKstShort(event.at)}</time>
          <span className="min-w-0 truncate font-mono text-ink">{findLabel(data, event.model)}</span>
          <span className="schip" data-size="sm" data-tone={event.is_enabled ? "confirmed" : event.is_auto ? "on_hold" : "excluded"}>
            {t(event.is_enabled ? "ai.events.on" : "ai.events.off")} · {t(event.is_auto ? "ai.events.auto" : "ai.events.admin")}
          </span>
          <span className="min-w-0 text-ink-2">{describe(event)}</span>
        </li>
      ))}
    </ul>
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
      {data !== null && data.enabled && data.models.length > 0 && data.models.every((model) => !model.is_enabled) && (
        <InlineNotice testId="ai-models-none-on" tone="error">
          {t("ai.models.noneOn")}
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
            <p className="text-sm text-ink-3" data-testid="ai-health-hint">
              {data.health.is_running
                ? t("ai.models.healthHint", { min: formatMinutes(data.health.interval_seconds), fails: data.health.fail_threshold, oks: data.health.ok_threshold })
                : t("ai.models.healthOff")}
            </p>
            <ModelsTable data={data} onChanged={onChanged} />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink">{t("ai.events.title")}</h3>
            <p className="text-sm text-ink-3">{t("ai.events.hint")}</p>
            <EventsList data={data} />
          </div>
        </>
      )}
    </>
  );
}

