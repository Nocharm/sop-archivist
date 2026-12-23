// Batch 탭 둘째 갈래 "사유"(2026-12-06 명세 §3) - 이 묶음 행들의 Justification 고유값(값 · 행 수 · 묶음 수, 서버 GET /justifications)을 늘어놓고
// 비슷한 것을 훑어 한 글로 맞춘다: 오름 · 내림차순 · 거름(lib/justification-model.ts), 값을 눌러 고치면 확인 한 줄("n행이 바뀝니다")과 함께
// 그 글과 같은 행 전부를 새 글로(쓰기 줄의 justification_replace 하나 - POST /justifications/replace, Ctrl+Z 한 번). 빈 글로 바꾸면 지우기. 같은 글 판정은 서버다 -
// 고친 글이 그대로여도 단추는 켜 두고 서버 결과(바뀐 행 0 · 404 그 글 없음)를 따른다. 사유는 여러 줄일 수 있다(값은 줄을 바꿔 두 줄까지, 칸은 자라는 textarea).
// 목록은 탭이 보이는 동안 매핑 revision이 바뀔 때마다 다시 받는다(숨긴 탭은 <Activity>가 받기를 멈춘다).
"use client";

import { ArrowDownAZ, ArrowUpZA, MessageSquareText, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { JustificationText } from "@/components/assign/justification-box";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import { listBundleJustifications } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { listShownJustifications, planJustificationReplace, type JustificationOrder } from "@/lib/justification-model";
import { useLoaded } from "@/lib/use-loaded";

interface BatchJustificationPanelProps {
  bundleId: number;
  /** 다시 받는 열쇠 - 매핑 revision(과 거절 뒤 다시 읽기) */
  loadKey: string;
  canWrite: boolean;
  /** 보낸 바꾸기가 아직 줄에 있다 - 두 번 보내지 않게 단추를 쉰다 */
  isSending: boolean;
  /** 마지막으로 받아들여진 바꾸기에서 사유가 바뀐 행 수(서버 값) */
  result: number | null;
  onReplace: (from: string, to: string) => void;
  /** 위에 서는 갈래 고르기 */
  switcher: ReactNode;
}

interface Editing {
  /** 고치는 글(서버 목록의 text) - 행 수는 다시 받은 목록에서 읽는다 */
  from: string;
  draft: string;
}

export function BatchJustificationPanel({ bundleId, loadKey, canWrite, isSending, result, onReplace, switcher }: BatchJustificationPanelProps) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => listBundleJustifications(bundleId, signal), `${bundleId}:${loadKey}`);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<JustificationOrder>("asc");
  const [editing, setEditing] = useState<Editing | null>(null);
  const data = loaded.data;

  if (data === null) {
    return (
      <div className="asg-col-body grid content-start gap-3 p-3" role="tabpanel" aria-label={t("assign.batch.mode.justification")} data-testid="assign-batch-just">
        {switcher}
        {loaded.error !== null ? <LoadError error={loaded.error} onRetry={loaded.reload} testId="assign-batch-just" compact /> : <span className="sk h-24" aria-hidden data-testid="assign-batch-just-loading" />}
      </div>
    );
  }
  const shown = listShownJustifications(data.items, query, order);
  const editedItem = editing === null ? undefined : data.items.find((item) => item.text === editing.from);
  // 고치던 글이 다시 받은 목록에 없으면(그새 바뀜) 고치기를 접는다 - 렌더 중 상태 맞추기
  if (editing !== null && editedItem === undefined) setEditing(null);
  const plan = editing === null || editedItem === undefined ? null : planJustificationReplace(editedItem.rows, editing.draft);
  const canReplace = canWrite && plan !== null && !isSending && !loaded.isLoading;

  function submit() {
    if (editing === null || !canReplace) return;
    onReplace(editing.from, editing.draft);
    setEditing(null);
  }

  return (
    <div className="asg-bat" role="tabpanel" aria-label={t("assign.batch.mode.justification")} data-testid="assign-batch-just" data-loading={loaded.isLoading ? "" : undefined}>
      <header className="asg-ihd" data-testid="assign-batch-just-summary">
        {switcher}
        <p className="asg-bat-intro">{t("assign.batch.just.intro")}</p>
        <div className="flex min-w-0 items-center gap-2">
          <input
            type="search"
            className="asg-field min-w-0 flex-1"
            value={query}
            placeholder={t("assign.batch.just.filter")}
            aria-label={t("assign.batch.just.filter")}
            data-testid="assign-batch-just-filter"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") event.currentTarget.blur();
            }}
          />
          <Tooltip label={t(order === "asc" ? "assign.batch.just.sortAsc" : "assign.batch.just.sortDesc")}>
            <button
              type="button"
              className="btn ghost"
              aria-label={t(order === "asc" ? "assign.batch.just.sortAsc" : "assign.batch.just.sortDesc")}
              data-order={order}
              data-testid="assign-batch-just-sort"
              onClick={() => setOrder(order === "asc" ? "desc" : "asc")}
            >
              {order === "asc" ? <ArrowDownAZ size={15} strokeWidth={1.5} aria-hidden /> : <ArrowUpZA size={15} strokeWidth={1.5} aria-hidden />}
            </button>
          </Tooltip>
          <b className="tabular-nums text-xs text-ink-3" data-testid="assign-batch-just-count">
            {shown.length}/{data.items.length}
          </b>
        </div>
      </header>

      <div className="asg-ibd">
        {data.items.length === 0 ? (
          <EmptyState icon={MessageSquareText} compact testId="assign-batch-just-empty" title={t("assign.batch.just.emptyTitle")} body={t("assign.batch.just.emptyBody")} />
        ) : (
          <ul className="asg-bat-list" data-testid="assign-batch-just-list">
            {shown.map((item, at) => {
              const isEditing = editing !== null && editing.from === item.text;
              return (
                <li key={item.text} className="asg-bat-row asg-just-row" data-editing={isEditing ? "" : undefined} data-testid={`assign-batch-just-item-${at}`}>
                  {isEditing && editing !== null ? (
                    <div className="grid min-w-0 gap-1.5">
                      <JustificationText
                        value={editing.draft}
                        testId="assign-batch-just-input"
                        ariaLabel={t("assign.batch.just.edit", { text: item.text })}
                        autoFocus
                        onChange={(draft) => setEditing({ from: editing.from, draft })}
                        onEnter={submit}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.stopPropagation();
                            setEditing(null);
                          }
                        }}
                      />
                      {plan !== null && (
                        <p className="asg-bat-confirm" role="status" data-testid="assign-batch-just-plan" data-kind={plan.kind}>
                          {t(plan.kind === "clear" ? "assign.batch.just.willClear" : "assign.batch.just.willChange", { n: plan.rows })}
                        </p>
                      )}
                      <div className="flex min-w-0 items-center gap-2">
                        <button type="button" className="btn pri" disabled={!canReplace} data-testid="assign-batch-just-confirm" onClick={submit}>
                          {t(plan?.kind === "clear" ? "assign.batch.just.clear" : "assign.batch.just.replace")}
                        </button>
                        <button type="button" className="btn ghost" data-testid="assign-batch-just-cancel" onClick={() => setEditing(null)}>
                          <X size={16} strokeWidth={1.5} aria-hidden />
                          {t("common.cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="asg-bat-go"
                      disabled={!canWrite}
                      aria-label={t("assign.batch.just.edit", { text: item.text })}
                      data-testid={`assign-batch-just-edit-${at}`}
                      onClick={() => setEditing({ from: item.text, draft: item.text })}
                    >
                      <span className="asg-just-text">{item.text}</span>
                    </button>
                  )}
                  <span className="asg-bat-n" data-testid={`assign-batch-just-n-${at}`}>
                    {t("assign.batch.just.counts", { rows: item.rows, paragraphs: item.paragraphs })}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="asg-bat-foot">
        {result !== null && (
          <p className="asg-bat-result" role="status" data-testid="assign-batch-just-result">
            {t("assign.batch.just.result", { n: result })}
          </p>
        )}
        {canWrite && <span className="asg-bat-hint">{t("assign.batch.just.undoHint", { key: formatAssignKey("undo") })}</span>}
      </footer>
    </div>
  );
}
