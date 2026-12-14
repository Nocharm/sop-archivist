// 배정 화면 오른쪽 칸의 Batch 탭(사용자 결정 2026-12-06) - 보내지 않은 As-is 문단 가운데 보내면 바뀌지 않음이 되는 To-be 문단이 하나인 것을 훑어보고 한 번에 보낸다.
// 무엇이 같은지는 서버(GET /exact-matches - exact_match.match_batch_paragraphs)가 정하고 이 판은 그 목록을 그린다(G15, 판정 사본 없음).
// 위: 가벼운 요약(후보 · 애매 수, As-is 문서마다의 수 - 누르면 그 문서만). 가운데: 목록(문단 번호 · 제목 → To-be 문서 › 문단, 줄 수 - 기본 모두 체크,
// 줄 단위 후보(2단계 - 줄마다 제자리로 나눠 보내 Split이 된다)는 Split 표와 갈 곳 여럿(앞 셋 + 외 n곳),
// 줄을 누르면 그 문단으로 커서가 가고 To-be Tree는 그 문단을 펼쳐 보인다 - 고르지는 않는다). 아래: "n개 보내기"(쓰기 줄의 exact_send 하나 - Ctrl+Z 한 번이 모두 되돌린다)와 보낸 결과 한 줄.
// 목록은 탭이 보이는 동안 매핑 revision이 바뀔 때마다 다시 받는다(숨긴 탭은 <Activity>가 받기를 멈춘다). 셈은 lib/batch-model.ts. Batch 탭의 첫째 갈래다(batch-tab.tsx - 머리 맨 위에 갈래 고르기).
"use client";

import { ArrowRight, CopyCheck, Send } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import { getExactMatches, type ExactMatch } from "@/lib/api-assign";
import type { SideDocument } from "@/lib/api-paragraphs";
import { formatAssignKey } from "@/lib/assign-keys";
import {
  countByDocument,
  listCheckedMatches,
  listShownMatches,
  readBatchFocus,
  readCheckAll,
  readShownDocument,
  setAllChecked,
  setOneChecked,
  type BatchResult,
} from "@/lib/batch-model";
import { useI18n } from "@/lib/i18n";
import { formatParagraphLabelWithDoc, type ParagraphIndex } from "@/lib/paragraph-model";
import { useLoaded } from "@/lib/use-loaded";

const NO_IDS: ReadonlySet<number> = new Set();
const SHOWN_SPLIT_TARGETS = 3; // 줄 단위 후보 한 줄에 보이는 갈 곳 수 - 넘는 것은 "외 n곳"(툴팁에 나머지의 Excel Step No.), 목록이 한 후보로 길어지지 않게

interface BatchTarget {
  id: number;
  label: string;
  title: string;
}

/** 후보가 갈 곳 - 문단째는 하나, 줄 단위는 split 차례 그대로(갈 곳마다의 줄 수는 그리지 않는다 - 오른쪽 총 줄 수와 겹치고 섹션 제목을 줄인다) */
function listBatchTargets(item: ExactMatch): BatchTarget[] {
  if (item.split.length === 0) return [{ id: item.target_paragraph_id, label: item.target_label, title: item.target_title }];
  return item.split.map((split) => ({ id: split.target_paragraph_id, label: split.target_label, title: split.target_title }));
}

interface BatchPanelProps {
  bundleId: number;
  /** 화면이 보고 있는 매핑의 revision - 바뀌면 목록을 다시 받는다 */
  revision: number;
  asis: readonly SideDocument[];
  /** To-be 문단 색인 */
  tobeIndex: ParagraphIndex;
  /** 커서 As-is 문단 - 그 줄을 칠한다 */
  cursorParagraphId: number | null;
  canWrite: boolean;
  /** 보낸 Batch가 아직 줄에 있다 - 두 번 보내지 않게 단추를 쉰다 */
  isSending: boolean;
  /** 마지막으로 받아들여진 Batch 보내기의 결과(서버 수) */
  result: BatchResult | null;
  onSend: (items: readonly ExactMatch[]) => void;
  /** 줄을 눌렀다 - 그 As-is 문단으로 커서를 옮기고(Send 탭과 같은 고르기) To-be Tree에서 그 문단을 보이게 한다(targetId null이면 나무에 없는 문단) */
  onPick: (paragraphId: number, targetId: number | null) => void;
  /** 위에 서는 갈래 고르기(batch-tab.tsx) */
  switcher?: ReactNode;
}

export function BatchPanel({ bundleId, revision, asis, tobeIndex, cursorParagraphId, canWrite, isSending, result, onSend, onPick, switcher }: BatchPanelProps) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getExactMatches(bundleId, signal), `${bundleId}:${revision}`);
  const [unchecked, setUnchecked] = useState<ReadonlySet<number>>(NO_IDS);
  const [documentFilter, setDocumentFilter] = useState<number | null>(null);
  const data = loaded.data;

  if (data === null) {
    return (
      <div className="asg-col-body grid content-start gap-3 p-3" role="tabpanel" aria-label={t("assign.tab.batch")} data-testid="assign-batch">
        {switcher}
        {loaded.error !== null ? <LoadError error={loaded.error} onRetry={loaded.reload} testId="assign-batch" compact /> : <span className="sk h-24" aria-hidden data-testid="assign-batch-loading" />}
      </div>
    );
  }
  const items = data.items;
  const documentNames = new Map(asis.map((document) => [document.id, document.doc_no || document.title]));
  const byDocument = countByDocument(items);
  const shownDocument = readShownDocument(items, documentFilter);
  const shown = listShownMatches(items, shownDocument);
  const checked = listCheckedMatches(shown, unchecked);
  const checkAll = readCheckAll(shown, unchecked);
  const canSend = canWrite && checked.length > 0 && !isSending && !loaded.isLoading;

  return (
    <div className="asg-bat" role="tabpanel" aria-label={t("assign.tab.batch")} data-testid="assign-batch" data-loading={loaded.isLoading ? "" : undefined}>
      <header className="asg-ihd" data-testid="assign-batch-summary">
        {switcher}
        <p className="asg-bat-intro">{t("assign.batch.intro")}</p>
        <div className="asg-imeta">
          <span className="asg-pill" data-tone={items.length > 0 ? "acc" : undefined} data-testid="assign-batch-candidates">
            {t("assign.batch.candidates", { n: data.counts.candidates })}
          </span>
          <span className="asg-pill" data-testid="assign-batch-ambiguous">
            {t("assign.batch.ambiguous", { n: data.counts.ambiguous })}
          </span>
          <InfoTip text={t("assign.batch.ambiguousTip")} testId="assign-batch-ambiguous-tip" />
        </div>
        {byDocument.length > 0 && (
          <div className="asg-bat-docs" role="group" aria-label={t("assign.batch.documents")}>
            <button type="button" className="chip-toggle asg-fchip" aria-pressed={shownDocument === null} data-testid="assign-batch-doc-all" onClick={() => setDocumentFilter(null)}>
              {t("assign.batch.allDocuments")}
              <b className="tabular-nums">{items.length}</b>
            </button>
            {byDocument.map(({ documentId, n }) => (
              <button
                key={documentId}
                type="button"
                className="chip-toggle asg-fchip"
                aria-pressed={shownDocument === documentId}
                data-testid={`assign-batch-doc-${documentId}`}
                onClick={() => setDocumentFilter(shownDocument === documentId ? null : documentId)}
              >
                <span className="asg-ellipsis">{documentNames.get(documentId) ?? `#${documentId}`}</span>
                <b className="tabular-nums">{n}</b>
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="asg-ibd">
        {items.length === 0 ? (
          <EmptyState icon={CopyCheck} compact testId="assign-batch-empty" title={t("assign.batch.emptyTitle")} body={t("assign.batch.emptyBody")} />
        ) : (
          <section className="asg-isec" aria-label={t("assign.tab.batch")}>
            <div className="asg-bat-head">
              <Checkbox
                checked={checkAll === "all"}
                indeterminate={checkAll === "some"}
                disabled={!canWrite}
                label={t("assign.batch.checkAll")}
                testId="assign-batch-check-all"
                onChange={(isChecked) => setUnchecked(setAllChecked(shown, unchecked, isChecked))}
              />
              <span className="flex-1" />
              <b className="tabular-nums" data-testid="assign-batch-count">
                {checked.length}/{shown.length}
              </b>
            </div>
            <ul className="asg-bat-list" data-testid="assign-batch-list">
              {shown.map((item) => {
                const targets = listBatchTargets(item);
                const rest = targets.slice(SHOWN_SPLIT_TARGETS);
                return (
                  <li key={item.paragraph_id} className="asg-bat-row" data-cursor={item.paragraph_id === cursorParagraphId ? "" : undefined} data-testid={`assign-batch-item-${item.paragraph_id}`}>
                    <Checkbox
                      checked={!unchecked.has(item.paragraph_id)}
                      disabled={!canWrite}
                      ariaLabel={t("assign.batch.checkOne", { key: item.label || item.title })}
                      testId={`assign-batch-check-${item.paragraph_id}`}
                      onChange={(isChecked) => setUnchecked(setOneChecked(unchecked, item.paragraph_id, isChecked))}
                    />
                    <button type="button" className="asg-bat-go" data-testid={`assign-batch-go-${item.paragraph_id}`} onClick={() => {
                        const focus = readBatchFocus(item, tobeIndex);
                        onPick(focus.paragraphId, focus.targetId);
                      }}>
                      <span className="asg-bat-from">
                        <span className="asg-bat-key">{item.label}</span>
                        <span className="asg-ellipsis">{item.title}</span>
                        {item.split.length > 0 && (
                          <Tooltip label={t("assign.batch.splitTip")}>
                            <span className="tag asg-bat-split" data-testid={`assign-batch-split-${item.paragraph_id}`}>
                              {t("assign.batch.splitTag", { n: item.split.length })}
                            </span>
                          </Tooltip>
                        )}
                      </span>
                      <span className="asg-bat-tos" data-testid={`assign-batch-to-${item.paragraph_id}`}>
                        {targets.slice(0, SHOWN_SPLIT_TARGETS).map((target, index) => {
                          const known = tobeIndex.get(target.id)?.paragraph;
                          const title = known === undefined ? target.title : known.title;
                          return (
                            <span key={target.id} className="asg-bat-to" data-testid={`assign-batch-to-${item.paragraph_id}-${index}`}>
                              <ArrowRight size={12} strokeWidth={1.75} aria-hidden className="flex-none" />
                              <span className="asg-ellipsis">
                                {known === undefined ? target.label : formatParagraphLabelWithDoc(target.id, tobeIndex)}
                                {title !== "" && <span className="text-ink-3"> {title}</span>}
                              </span>
                            </span>
                          );
                        })}
                        {rest.length > 0 && (
                          <Tooltip label={rest.map((target) => target.label).join(" · ")}>
                            <span className="asg-bat-more" data-testid={`assign-batch-more-${item.paragraph_id}`}>{t("assign.batch.moreTargets", { n: rest.length })}</span>
                          </Tooltip>
                        )}
                      </span>
                    </button>
                    <span className="asg-bat-n">{t("assign.panel.lineCount", { n: item.n_lines })}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <footer className="asg-bat-foot">
        {result !== null && (
          <p className="asg-bat-result" role="status" data-testid="assign-batch-result">
            {t("assign.batch.result", { sent: result.sent, skipped: result.skipped })}
          </p>
        )}
        {canWrite && (
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" className="btn pri" disabled={!canSend} data-testid="assign-batch-send" onClick={() => onSend(checked)}>
              <Send size={15} strokeWidth={1.5} aria-hidden />
              {t("assign.batch.send", { n: checked.length })}
            </button>
            <span className="asg-bat-hint">{t("assign.batch.undoHint", { key: formatAssignKey("undo") })}</span>
          </div>
        )}
      </footer>
    </div>
  );
}
