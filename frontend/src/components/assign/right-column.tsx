// 배정 화면의 오른쪽 칸(사용자 결정 2026-12-05 D16 탭 · 접기 · 바닥 판단 단추, D17 아이콘) - 아이콘 탭 Send(S) · Preview(O) · Batch(B, 사용자 결정 2026-12-06) · New(N, 2026-12-11), 탭 몸, 도움말, 아래에 붙은 판단 단추(Assign · Also to… · Mark Deleted · Unassign).
// 고른 탭만 이름과 글쇠를 펼치고 다른 탭은 올리면 이름이 뜬다. `]`로 접으면 44px 아이콘 레일이 되고(이 브라우저에 남는다 - lib/assign-layout.ts) 같은 아이콘의 판단 단추가 레일에 선다.
// 탭 몸은 숨겨도 그대로 둔다(<Activity>) - Send의 사유 칸 · 펼친 비교, Preview가 그린 원본, Batch의 체크가 탭을 오가도 남는다. Preview · Batch는 처음 열 때 붙인다(null이 아닐 때).
// 탭 줄 끝 도구 ⧉ · ▥(components/assign/preview-tools.tsx, D21): Preview가 떠 있으면 탭 아이콘에 ⧉ 표시, 옆 칸이면 Preview 탭이 빠진다(그때 preview는 null - 원본은 한 자리에만 붙는다).
// New 탭에서는 판단 단추 자리가 [Excel에 싣기] · [빼기]로 바뀐다(정한 것 갈래에는 단추가 없다) - As-is를 보내는 단추가 그 탭의 Enter와 어긋나지 않게. 접으면 New 탭은 보이지 않으니 레일은 그대로 판단 단추다.
"use client";

import { CircleOff, Copy, CopyCheck, CornerDownLeft, FileText, PanelRightClose, PanelRightOpen, Plus, Send, SquarePlus, Trash2, Unlink, type LucideIcon } from "lucide-react";
import { Activity, type ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { formatAssignKey, type AssignKeyId } from "@/lib/assign-keys";
import { setRightFolded, useAssignLayout } from "@/lib/assign-layout";
import { useI18n } from "@/lib/i18n";
import type { ToBeOnlyMark } from "@/lib/api-assign";
import type { PreviewDock, RightTab } from "@/lib/preview-model";
import { BUTTON_ICON } from "@/lib/ui-classes";

export type { RightTab } from "@/lib/preview-model";
type DecisionId = "assign" | "also" | "deleted" | "clear";

const TABS: readonly { id: RightTab; icon: LucideIcon; labelKey: string; keyId: AssignKeyId }[] = [
  { id: "send", icon: Send, labelKey: "assign.tab.send", keyId: "tab_send" },
  { id: "preview", icon: FileText, labelKey: "assign.tab.preview", keyId: "tab_preview" },
  { id: "batch", icon: CopyCheck, labelKey: "assign.tab.batch", keyId: "tab_batch" },
  { id: "new", icon: SquarePlus, labelKey: "assign.tab.new", keyId: "tab_new" },
];

/** New 탭의 바닥 단추 - 싣기는 Enter, 빼기는 X */
const NEW_ACTIONS: readonly { id: ToBeOnlyMark; icon: LucideIcon; labelKey: string; keyId: AssignKeyId; testId: string }[] = [
  { id: "added", icon: SquarePlus, labelKey: "assign.new.put", keyId: "assign", testId: "put" },
  { id: "no_row", icon: CircleOff, labelKey: "assign.new.drop", keyId: "new_drop", testId: "drop" },
];

// 판단 단추 - 펼친 칸과 접은 레일이 같은 아이콘을 쓴다(D17). Unassign은 U(사용자 요청 2026-12-10), 풀 것이 없으면 꺼진다.
// 미배정으로 되돌리기(Unassign · 링크 끊기)와 To-be에서 없어진 내용으로 저장(Mark Deleted · 휴지통)을 헷갈리지 않게 라벨 · 아이콘을 가르고, 무엇이 저장되는지는 툴팁 한 줄(tipKey - 사용자 요청 2026-12-06)
const DECISIONS: readonly { id: DecisionId; icon: LucideIcon; labelKey: string; keyId: AssignKeyId | null; tipKey: string | null }[] = [
  { id: "assign", icon: CornerDownLeft, labelKey: "assign.assign", keyId: "assign", tipKey: null },
  { id: "also", icon: Plus, labelKey: "assign.also", keyId: "also", tipKey: null },
  { id: "deleted", icon: Trash2, labelKey: "assign.markDeleted", keyId: "deleted", tipKey: "assign.markDeletedTip" },
  { id: "clear", icon: Unlink, labelKey: "assign.clear", keyId: "clear", tipKey: "assign.unassignTip" },
];

interface RightColumnProps {
  tab: RightTab;
  onTab: (tab: RightTab) => void;
  canWrite: boolean;
  /** Assign이 보낼 곳이 있다(추천이나 나무에서 고른 섹션) */
  canAssign: boolean;
  /** Also가 보낼 섹션이 있다(지금 고름에서 고른 것) */
  canAlso: boolean;
  /** Deleted로 표시할 수 있다 - 고른 As-is가 서버 상한(2,000) 안 */
  canDelete: boolean;
  /** Unassign이 지울 것이 있다(고른 대상 자신의 행 - assign-model canClearSource). 고른 것이 없을 때는 켜 두고 눌렀을 때 알린다 */
  canClear: boolean;
  onAssign: () => void;
  onAlso: () => void;
  onDeleted: () => void;
  onClear: () => void;
  /** Send 탭의 몸(고르기 판) */
  send: ReactNode;
  /** Preview 탭의 몸 - 한 번도 열지 않았으면 null */
  preview: ReactNode | null;
  /** Batch 탭의 몸 - 한 번도 열지 않았으면 null */
  batch: ReactNode | null;
  /** New 탭의 몸 - 한 번도 열지 않았으면 null */
  newTab: ReactNode | null;
  /** New 탭의 싣기 · 빼기 - 보낼 칸 수(0이면 꺼진다), null이면 단추를 세우지 않는다(정한 것 갈래) */
  newActions: { count: number; onMark: (mark: ToBeOnlyMark) => void } | null;
  /** 탭 몸과 판단 단추 사이(도움말) */
  help?: ReactNode;
  /** Preview가 서는 자리 - float면 탭 아이콘에 ⧉, side면 Preview 탭이 빠진다 */
  previewDock: PreviewDock;
  /** Preview 탭을 보는 동안 탭 줄에 서는 보기 고르기 */
  previewModes: ReactNode;
  /** 탭 줄 끝의 ⧉ · ▥ */
  previewTools: ReactNode;
}

export function RightColumn(props: RightColumnProps) {
  const { t } = useI18n();
  const { tab, canWrite } = props;
  const isFolded = useAssignLayout().rightFolded;
  const handlers: Record<DecisionId, () => void> = { assign: props.onAssign, also: props.onAlso, deleted: props.onDeleted, clear: props.onClear };
  const disabled: Record<DecisionId, boolean> = { assign: !props.canAssign, also: !props.canAlso, deleted: !props.canDelete, clear: !props.canClear };
  const withKey = (label: string, keyId: AssignKeyId | null) => (keyId === null ? label : `${label} · ${formatAssignKey(keyId)}`);
  const withTip = (label: string, tipKey: string | null) => (tipKey === null ? label : `${label} - ${t(tipKey)}`);
  // 옆 칸에 선 Preview는 탭이 아니다(시안 3-6) - 탭 줄과 레일에서 뺀다
  const tabs = props.previewDock === "side" ? TABS.filter((entry) => entry.id !== "preview") : TABS;
  const isNew = tab === "new";
  const { newActions } = props;
  const isFloating = props.previewDock === "float";
  const tabLabel = (id: RightTab, labelKey: string) => (id === "preview" && isFloating ? `${t(labelKey)} · ${t("assign.preview.floating")}` : t(labelKey));

  function openTab(next: RightTab) {
    props.onTab(next);
    setRightFolded(false);
  }

  return (
    <section className="asg-right" data-testid="assign-panel" data-folded={isFolded ? "" : undefined} aria-label={t("assign.panel.title")}>
      {isFolded && (
        <div className="asg-rside" data-testid="assign-rail">
          {tabs.map(({ id, icon: Icon, labelKey, keyId }) => (
            <Tooltip key={id} side="left" label={withKey(tabLabel(id, labelKey), keyId)}>
              <button type="button" className="asg-ri" data-on={tab === id ? "" : undefined} aria-label={t(labelKey)} data-testid={`assign-rail-tab-${id}`} onClick={() => openTab(id)}>
                <Icon size={16} strokeWidth={1.5} aria-hidden />
              </button>
            </Tooltip>
          ))}
          <hr />
          {canWrite &&
            DECISIONS.map(({ id, icon: Icon, labelKey, keyId, tipKey }) => (
              <Tooltip key={id} side="left" label={withTip(withKey(t(labelKey), keyId), tipKey)}>
                <button type="button" className="asg-ri" data-pri={id === "assign" ? "" : undefined} disabled={disabled[id]} aria-label={t(labelKey)} data-testid={`assign-rail-${id}`} onClick={handlers[id]}>
                  <Icon size={16} strokeWidth={1.5} aria-hidden />
                </button>
              </Tooltip>
            ))}
          <span className="flex-1" />
          <Tooltip side="left" label={withKey(t("assign.tool.unfold"), "fold_right")}>
            <button type="button" className="asg-ri" aria-label={t("assign.tool.unfold")} data-testid="assign-unfold" onClick={() => setRightFolded(false)}>
              <PanelRightOpen size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
        </div>
      )}
      <div className="asg-right-main">
        <div className="asg-rtabs" role="tablist" aria-label={t("assign.tabs.label")}>
          {tabs.map(({ id, icon: Icon, labelKey, keyId }) => {
            const isOn = tab === id;
            return (
              <Tooltip key={id} label={withKey(tabLabel(id, labelKey), keyId)} suppressed={isOn}>
                <button
                  type="button"
                  role="tab"
                  className="asg-rtab"
                  aria-selected={isOn}
                  aria-label={t(labelKey)}
                  data-floating={id === "preview" && isFloating ? "" : undefined}
                  data-testid={`assign-tab-${id}`}
                  onClick={() => props.onTab(id)}
                >
                  <Icon size={16} strokeWidth={1.5} aria-hidden />
                  {id === "preview" && isFloating && <Copy className="asg-rtab-mark" size={9} strokeWidth={2} aria-hidden />}
                  {isOn && (
                    <>
                      <span>{t(labelKey)}</span>
                      <kbd>{formatAssignKey(keyId)}</kbd>
                    </>
                  )}
                </button>
              </Tooltip>
            );
          })}
          <span className="flex-1" />
          {tab === "preview" && props.previewModes}
          {props.previewTools}
          <Tooltip align="end" label={withKey(t("assign.tool.fold"), "fold_right")}>
            <button type="button" className={BUTTON_ICON} aria-label={t("assign.tool.fold")} data-testid="assign-fold" onClick={() => setRightFolded(true)}>
              <PanelRightClose size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
        </div>
        <div className="asg-right-body">
          <Activity mode={tab === "send" ? "visible" : "hidden"}>{props.send}</Activity>
          {/* 접은 동안에도 숨긴다 - 그려지지 않는 칸에서는 원본의 쪽 나누기가 잴 것이 없다 */}
          {props.preview !== null && <Activity mode={tab === "preview" && !isFolded ? "visible" : "hidden"}>{props.preview}</Activity>}
          {/* 접은 동안에도 숨긴다 - 숨긴 판은 목록을 받지 않는다 */}
          {props.batch !== null && <Activity mode={tab === "batch" && !isFolded ? "visible" : "hidden"}>{props.batch}</Activity>}
          {/* 접은 동안에도 숨긴다 - 보이지 않는 판은 훑지 않는다 */}
          {props.newTab !== null && <Activity mode={isNew && !isFolded ? "visible" : "hidden"}>{props.newTab}</Activity>}
        </div>
        {props.help}
        {/* 아래 단추는 보이는 탭의 일이다 - New는 싣기 · 빼기, Batch는 판 안의 보내기 하나(batch-panel.tsx) */}
        {canWrite && isNew && newActions !== null && (
          <div className="asg-act" data-testid="assign-new-actions">
            {NEW_ACTIONS.map(({ id, icon: Icon, labelKey, keyId, testId }) => (
              <button key={id} type="button" className={id === "added" ? "btn pri" : "btn"} disabled={newActions.count === 0} data-testid={`assign-new-${testId}`} onClick={() => newActions.onMark(id)}>
                <Icon size={15} strokeWidth={1.5} aria-hidden />
                {t(labelKey)}
                {id === "added" && newActions.count > 0 && <span className="tabular-nums">{newActions.count}</span>}
                <kbd>{formatAssignKey(keyId)}</kbd>
              </button>
            ))}
          </div>
        )}
        {canWrite && !isNew && tab !== "batch" && (
          <div className="asg-act" data-testid="assign-actions">
            {DECISIONS.slice(0, 2).map(({ id, icon: Icon, labelKey, keyId }) => (
              <button key={id} type="button" className={id === "assign" ? "btn pri" : "btn"} disabled={disabled[id]} data-testid={`assign-do-${id}`} onClick={handlers[id]}>
                <Icon size={15} strokeWidth={1.5} aria-hidden />
                {t(labelKey)}
                {keyId !== null && <kbd>{formatAssignKey(keyId)}</kbd>}
              </button>
            ))}
            <div className="asg-act-row">
              {DECISIONS.slice(2).map(({ id, icon: Icon, labelKey, keyId, tipKey }) => (
                <Tooltip key={id} label={tipKey === null ? t(labelKey) : t(tipKey)}>
                  <button type="button" className="btn ghost" data-testid={`assign-do-${id}`} onClick={handlers[id]}>
                    <Icon size={15} strokeWidth={1.5} aria-hidden />
                    {t(labelKey)}
                    {keyId !== null && <kbd>{formatAssignKey(keyId)}</kbd>}
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
