// 관리 > Usage > Recording settings 창 - 갈래 셋(오류 · 느림 / 쓰기 / 읽기)을 켜고 끄고, 펼치면 기능 하나씩도. 맨 아래 바뀐 이력. 바꾸기는 permission.manage만(없으면 읽기만).
"use client";

import { ChevronDown, ChevronRight, Loader2, X } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/tooltip";
import { translateOrRaw } from "@/lib/admin-format";
import { putRecording, type Recording, type RecordingChange, type RecordingGroup } from "@/lib/api-usage";
import { humanizeApiError } from "@/lib/api-errors";
import { formatKstShort } from "@/lib/datetime";
import { getDisplayName } from "@/lib/display-name";
import { useI18n } from "@/lib/i18n";
import { BUTTON_ICON, BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";
import {
  RECORDING_GROUPS,
  buildRecordingInput,
  groupFeatures,
  isSameRecording,
  readRecordingDraft,
  setFeatureOn,
  setGroupOn,
  type RecordingDraft,
} from "@/lib/usage-model";

interface UsageRecordingModalProps {
  recording: Recording;
  /** permission.manage - 없으면 칸과 저장이 꺼진다 */
  canEdit: boolean;
  onClose: () => void;
  onSaved: (next: Recording) => void;
}

/** 처음 펼칠 갈래 - 안에 꺼진 기능이 있는 것만 */
function listOpenGroups(draft: RecordingDraft, byGroup: Record<"write" | "read", string[]>): Set<string> {
  return new Set((["write", "read"] as const).filter((group) => byGroup[group].some((key) => draft.features.has(key))));
}

export function UsageRecordingModal({ recording, canEdit, onClose, onSaved }: UsageRecordingModalProps) {
  const { t } = useI18n();
  const byGroup = groupFeatures(recording.features);
  const [draft, setDraft] = useState(() => readRecordingDraft(recording));
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => listOpenGroups(readRecordingDraft(recording), byGroup));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const isChanged = !isSameRecording(draft, recording);
  const nameOf = (key: string) => translateOrRaw(t, `usage.feature.${key}`, key);

  const toggleOpen = (group: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      onSaved(await putRecording(buildRecordingInput(draft)));
    } catch (err) {
      setError(err);
      setIsSaving(false);
    }
  };

  const saveButton = (
    <button type="button" className={BUTTON_PRIMARY} data-testid="usage-recording-save" disabled={!canEdit || !isChanged || isSaving} onClick={() => void handleSave()}>
      {isSaving && <Loader2 size={16} strokeWidth={1.5} className="animate-spin" />}
      {t("common.save")}
    </button>
  );

  return (
    <Modal
      title={t("usage.recording.title")}
      testId="usage-recording"
      size="md"
      onClose={onClose}
      isBusy={isSaving}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="usage-recording-cancel" disabled={isSaving} onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          {canEdit ? saveButton : <Tooltip label={t("usage.recording.needManage")} align="end">{saveButton}</Tooltip>}
        </>
      }
    >
      <p className="adm-note">{t("usage.recording.intro")}</p>
      {!canEdit && <p className="adm-note" data-testid="usage-recording-readonly">{t("usage.recording.readOnly")}</p>}
      <div className="adm-usage-groups">
        {RECORDING_GROUPS.map((group) => (
          <RecordingGroupRow
            key={group}
            group={group}
            features={group === "problems" ? [] : byGroup[group]}
            draft={draft}
            canEdit={canEdit && !isSaving}
            isOpen={openGroups.has(group)}
            nameOf={nameOf}
            onToggleOpen={() => toggleOpen(group)}
            onChange={setDraft}
          />
        ))}
      </div>
      {error !== null && (
        <InlineNotice testId="usage-recording-error" tone="error">
          {humanizeApiError(error, t)}
        </InlineNotice>
      )}
      <RecordingHistory history={recording.history} nameOf={nameOf} />
    </Modal>
  );
}

interface RecordingGroupRowProps {
  group: RecordingGroup;
  features: readonly string[];
  draft: RecordingDraft;
  canEdit: boolean;
  isOpen: boolean;
  nameOf: (key: string) => string;
  onToggleOpen: () => void;
  onChange: (update: (draft: RecordingDraft) => RecordingDraft) => void;
}

function RecordingGroupRow({ group, features, draft, canEdit, isOpen, nameOf, onToggleOpen, onChange }: RecordingGroupRowProps) {
  const { t } = useI18n();
  const isOn = !draft.groups.has(group);
  const isPartial = isOn && features.some((key) => draft.features.has(key));
  const groupName = t(`usage.group.${group}`);

  return (
    <div className="adm-usage-group" data-testid={`usage-recording-group-${group}`}>
      <div className="adm-usage-group-head">
        {features.length > 0 ? (
          <Tooltip label={t(isOpen ? "usage.recording.collapse" : "usage.recording.expand", { group: groupName })}>
            <button
              type="button"
              className={BUTTON_ICON}
              aria-expanded={isOpen}
              aria-label={t(isOpen ? "usage.recording.collapse" : "usage.recording.expand", { group: groupName })}
              data-testid={`usage-recording-expand-${group}`}
              onClick={onToggleOpen}
            >
              {isOpen ? <ChevronDown size={16} strokeWidth={1.5} /> : <ChevronRight size={16} strokeWidth={1.5} />}
            </button>
          </Tooltip>
        ) : (
          <span className="adm-usage-group-gap" aria-hidden />
        )}
        <Checkbox
          checked={isOn}
          indeterminate={isPartial}
          disabled={!canEdit}
          testId={`usage-recording-${group}`}
          onChange={(next) => onChange((current) => setGroupOn(current, group, next))}
          label={
            <span className="adm-two">
              <span className="adm-t1">{groupName}</span>
              <span className="adm-t2">{t(`usage.group.${group}.hint`)}</span>
            </span>
          }
        />
      </div>
      {isOpen && features.length > 0 && (
        <div className="adm-usage-features">
          {features.map((key) => (
            <Checkbox
              key={key}
              checked={isOn && !draft.features.has(key)}
              disabled={!canEdit || !isOn}
              testId={`usage-recording-feature-${key}`}
              label={nameOf(key)}
              onChange={(next) => onChange((current) => setFeatureOn(current, key, next))}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RecordingHistory({ history, nameOf }: { history: readonly RecordingChange[]; nameOf: (key: string) => string }) {
  const { t, lang } = useI18n();
  // 서버는 오래된 것부터 - 최근 바꾼 것이 위에
  const newestFirst = [...history].reverse();
  const describeChange = (change: RecordingChange) => {
    const items = [...change.disabled_groups.map((group) => t(`usage.group.${group}`)), ...change.disabled_features.map(nameOf)];
    return items.length === 0 ? t("usage.recording.allOn") : t("usage.recording.offList", { items: items.join(", ") });
  };

  return (
    <div className="adm-sect">
      <h3 className="adm-label">{t("usage.recording.history")}</h3>
      {newestFirst.length === 0 ? (
        <p className="adm-note" data-testid="usage-recording-history-empty">
          {t("usage.recording.historyEmpty")}
        </p>
      ) : (
        <ul className="adm-usage-history" data-testid="usage-recording-history">
          {newestFirst.map((change, index) => (
            <li key={`${change.at}-${index}`} data-testid={`usage-recording-change-${index}`}>
              <span className="adm-meta">{formatKstShort(change.at)}</span>
              <span className="adm-usage-history-who">{getDisplayName({ ...change, login_id: change.by }, lang)}</span>
              <span className="adm-usage-history-what">{describeChange(change)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
