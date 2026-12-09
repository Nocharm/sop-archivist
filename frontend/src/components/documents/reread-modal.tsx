// To-be 다시 읽기 창(1차 B4) - 열면 미리 보기(apply: false)를 받아 바뀌는 섹션의 전후와 숫자를 그리고, [Re-read]를 누르면 바로 쓴다(창이 확인이다 - 두 번 묻지 않는다).
// 행 · 숫자 · 옮김은 서버가 셈한 값이고 화면은 그리기만 한다(보이기 규칙 lib/reread-model.ts). 바뀌는 것이 없으면 알림 한 줄과 닫기만.
"use client";

import { ArrowUpRight, RotateCw, X } from "lucide-react";
import { Fragment, useState } from "react";

import { Modal } from "@/components/modal";
import { LoadError } from "@/components/ui/load-error";
import { Truncate } from "@/components/ui/motion";
import { ApiError } from "@/lib/api";
import { rereadTobe, type RereadResult, type SopDocument } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";
import { isRereadDanger, isRereadNoChange, listRereadCounts, planRereadRows, readRereadTones, type RereadCellTone } from "@/lib/reread-model";
import { useLoaded } from "@/lib/use-loaded";

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3";
// 막대 쪽 모서리는 직각 - 둥글면 손톱처럼 보인다. 칠은 중립 바탕에 토큰 색 막대만(색만으로 알리지 않게 칸 안에 낱말도 둔다)
const CELL_TONE: Record<RereadCellTone, string> = {
  plain: "rounded-sm",
  added: "rounded-r-sm border-l-2 border-accent bg-sunken",
  changed: "rounded-r-sm border-l-2 border-accent bg-sunken",
  gone: "rounded-r-sm border-l-2 border-warn bg-sunken",
};
const TONE_WORD: Partial<Record<RereadCellTone, { key: string; className: string }>> = {
  added: { key: "documents.reread.new", className: "text-accent" },
  changed: { key: "documents.reread.changed", className: "text-accent" },
  gone: { key: "documents.reread.gone", className: "text-warn" },
};

interface RereadModalProps {
  document: SopDocument;
  /** 지금 묶음 revision - 아직 읽지 못했으면 null */
  readRevision: () => number | null;
  /** 쓰기가 끝났다 - 문서 줄 · revision을 넣고 창을 닫는다 */
  onDone: (result: RereadResult) => void;
  /** 쓰기가 거절됐다 - 알리고 409면 묶음 · 목록을 다시 읽는다. 끝나면 revision 다툼일 때 창이 미리 보기를 다시 받는다 */
  onError: (error: unknown) => Promise<void>;
  onClose: () => void;
}

interface RereadCellProps {
  testId: string;
  tone: RereadCellTone;
  label: string;
  title: string;
  mappings: number;
  /** 옮겨 오는 수(새 나무 쪽) */
  movedIn?: number;
  /** 옮겨 나가는 수(지금 쪽) */
  movedOut?: number;
}

function RereadCell({ testId, tone, label, title, mappings, movedIn = 0, movedOut = 0 }: RereadCellProps) {
  const { t } = useI18n();
  const word = TONE_WORD[tone];
  return (
    <div className={`flex min-w-0 items-center gap-1.5 px-2 py-1 text-[13px] ${CELL_TONE[tone]}`} data-testid={testId} data-tone={tone}>
      {label && <span className="flex-none font-mono text-xs text-ink-2">{label}</span>}
      <Truncate text={title} className="min-w-0 flex-1 text-ink" />
      {word && <span className={`flex-none text-[11px] font-medium ${word.className}`}>{t(word.key)}</span>}
      <span className="pill quiet flex-none tabular-nums" data-testid={`${testId}-mapped`}>
        {t("documents.reread.mapped", { n: mappings })}
      </span>
      {movedIn > 0 && (
        <span className="pill active flex-none tabular-nums" data-testid={`${testId}-moved-in`}>
          {t("documents.reread.movedIn", { n: movedIn })}
        </span>
      )}
      {movedOut > 0 && (
        <span className="pill dash flex-none tabular-nums" data-testid={`${testId}-moved-out`}>
          <ArrowUpRight size={12} strokeWidth={1.5} aria-hidden />
          {t("documents.reread.movedOut", { n: movedOut })}
        </span>
      )}
    </div>
  );
}

export function RereadModal({ document, readRevision, onDone, onError, onClose }: RereadModalProps) {
  const { t } = useI18n();
  const [isExpanded, setIsExpanded] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const preview = useLoaded((signal) => {
    const revision = readRevision();
    if (revision === null) return Promise.reject(new Error("bundle revision is not loaded"));
    return rereadTobe(document.id, { revision, apply: false }, signal);
  }, String(document.id));
  const result = preview.data;
  const hasChanges = result !== null && !isRereadNoChange(result);

  async function handleApply() {
    if (result === null) return;
    // 미리 보기를 지은 revision으로 쓴다 - 그 뒤 다른 쓰기가 있었으면 409로 막혀 본 적 없는 매핑을 지우지 않는다(미리 보기를 다시 받는다)
    const revision = result.bundle_revision;
    setIsApplying(true);
    try {
      onDone(await rereadTobe(document.id, { revision, apply: true }));
    } catch (error) {
      await onError(error);
      // 그 사이 다른 쓰기(구조 고침 · 배정)가 있었다 - 본 그림이 낡았으니 새 revision으로 다시 받아 보인다
      if (error instanceof ApiError && error.rule?.code === "revision_conflict") preview.reload();
    } finally {
      setIsApplying(false);
    }
  }

  function renderBody() {
    if (result === null) {
      if (preview.error !== null) return <LoadError error={preview.error} onRetry={preview.reload} testId="documents-reread" compact />;
      return <span className="sk h-24" aria-hidden data-testid="documents-reread-loading" />;
    }
    if (!hasChanges) {
      return (
        <p className="text-[13px] leading-5 text-ink" data-testid="documents-reread-nochange">
          {t("documents.reread.noChange")}
        </p>
      );
    }
    const plan = planRereadRows(result, isExpanded);
    return (
      <>
        <div className="rounded-md border border-line" data-testid="documents-reread-picture">
          <div className={`${COLUMNS} border-b border-line px-2 py-1.5 text-xs font-medium text-ink-3`} aria-hidden>
            <span className="px-2">{t("documents.reread.now")}</span>
            <span className="px-2">{t("documents.reread.after")}</span>
          </div>
          <ul className="grid max-h-[50vh] gap-1 overflow-y-auto p-2" data-testid="documents-reread-rows">
            {plan.rows.map((row, index) => {
              const tones = readRereadTones(row);
              const rowId = `documents-reread-row-${index}`;
              return (
                <li key={`${row.before?.path ?? ""}|${row.after?.path ?? ""}`} className={COLUMNS} data-testid={rowId} data-change={row.change}>
                  {row.before ? (
                    <RereadCell testId={`${rowId}-before`} tone={tones.before} label={row.before.label} title={row.before.title} mappings={row.before.mappings} movedOut={row.before.moved_out} />
                  ) : (
                    <span aria-hidden />
                  )}
                  {row.after ? (
                    <RereadCell testId={`${rowId}-after`} tone={tones.after} label={row.after.label} title={row.after.title} mappings={row.after.mappings} movedIn={row.after.moved_in} />
                  ) : (
                    <span aria-hidden />
                  )}
                </li>
              );
            })}
          </ul>
          {plan.hiddenCount > 0 && (
            <div className="border-t border-line px-4 py-1.5 text-xs text-ink-3">
              {plan.canExpand ? (
                <button type="button" className="btn ghost" data-testid="documents-reread-more" onClick={() => setIsExpanded(true)}>
                  {t("documents.reread.showMore", { n: plan.hiddenCount })}
                </button>
              ) : (
                <span data-testid="documents-reread-not-listed">{t("documents.reread.notListed", { n: plan.hiddenCount })}</span>
              )}
            </div>
          )}
        </div>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-[13px]" data-testid="documents-reread-counts">
          {listRereadCounts(result.counts).map((line) => (
            <Fragment key={line.key}>
              <dt className={line.isLoss ? "text-warn" : "text-ink-2"}>{t(`documents.reread.count.${line.key}`)}</dt>
              <dd className={`text-right tabular-nums ${line.isLoss ? "font-semibold text-warn" : "text-ink"}`} data-testid={`documents-reread-count-${line.key}`}>
                {line.before === undefined ? line.value : `${line.before} → ${line.value}`}
              </dd>
            </Fragment>
          ))}
        </dl>
        <p className="text-xs leading-5 text-ink-3" data-testid="documents-reread-edits-note">
          {t("documents.reread.editsNote")}
        </p>
      </>
    );
  }

  return (
    <Modal
      title={t("documents.reread.title")}
      subtitle={<Truncate text={document.file_name} className="min-w-0 max-w-full" />}
      size="xl"
      testId="documents-reread"
      isBusy={isApplying}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" data-testid="documents-reread-dismiss" disabled={isApplying} onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.close")}
          </button>
          {hasChanges && (
            <button
              type="button"
              className={`btn ${isRereadDanger(result.counts) ? "danger" : "pri"}`}
              data-testid="documents-reread-apply"
              data-danger={isRereadDanger(result.counts) ? "" : undefined}
              disabled={isApplying || preview.isLoading}
              onClick={() => void handleApply()}
            >
              <RotateCw size={16} strokeWidth={1.5} aria-hidden />
              {t("documents.reread")}
            </button>
          )}
        </>
      }
    >
      <p className="text-[13px] leading-5 text-ink-2" data-testid="documents-reread-body">
        {t("documents.reread.body")}
      </p>
      {renderBody()}
    </Modal>
  );
}
