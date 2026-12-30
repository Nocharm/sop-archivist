// 배정 화면 오른쪽 칸의 Batch 탭(사용자 결정 2026-12-06, 넓힘 2026-12-15) - 보내지 않은 As-is 문단 가운데 Same text(보내면 바뀌지 않음)와 Similar(제목만 다름 · 낱말이
// 적중률 이상 든 곳)를 적중률 높은 차례로 훑어보고 한 번에 보낸다. 무엇이 후보인지 · 차례 · 처음 체크는 서버(GET /exact-matches - exact_match.match_batch_paragraphs)가
// 정하고 이 판은 그 목록을 그린다(G15, 판정 사본 없음). 조절값 셋(낱말 적중률 · 글자 하한 슬라이더, 뜻 거름)은 사람마다 브라우저에 기억한다(ui-prefs).
// 위: 조절값과 가벼운 요약(애매 수, As-is 문서마다의 수 - 누르면 그 문서만, 전체 칩이 후보 수). 가운데: 목록(문단 번호 · 제목 → To-be 문서 › 문단, 꼬리표, 줄 수 - 처음 체크는 한 곳인 Same text만,
// 줄 단위 후보(2단계 - 줄마다 제자리로 나눠 보내 Split이 된다)는 Split 표와 갈 곳 여럿(앞 셋 + 외 n곳). 긴 섹션으로 가는 Same text는 섹션 뒤에 "줄 4–5"(그 줄로 보낸다),
// Similar는 갈 곳 밑에 근거 줄(보여 주기만 - 사용자 결정 2026-12-15 줄 추천 Q7 A · Q8 A, 판정은 서버),
// 줄을 누르면 그 문단으로 커서가 가고 To-be Tree는 그 문단을 펼쳐 보인다 - 고르지는 않는다). 아래: "n개 보내기"(이 탭의 보내기는 이것 하나 - Enter도 같다, 사용자 결정 2026-12-23. 쓰기 줄의 exact_send 하나 - Ctrl+Z 한 번이 모두 되돌린다)와 보낸 결과 한 줄.
// 목록은 탭이 보이는 동안 매핑 revision이 바뀔 때마다 다시 받는다(숨긴 탭은 <Activity>가 받기를 멈춘다). 머리 오른쪽 ↻(사용자 결정 2026-12-15 시안 q3)는
// 매핑을 다시 읽어(남이 고친 것까지 - 이 화면은 그 전엔 모른다) revision을 따른 뒤 목록을 새로 센다. 셈은 lib/batch-model.ts. Batch 탭의 첫째 갈래다(batch-tab.tsx - 머리 맨 위에 갈래 고르기).
"use client";

import { ArrowRight, CopyCheck, RotateCw, Send } from "lucide-react";
import { useImperativeHandle, useState, type ReactNode, type Ref } from "react";

import { BatchKnobs } from "@/components/assign/batch-knobs";

import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import { getExactMatches, type BatchParams, type ExactMatch } from "@/lib/api-assign";
import type { SideDocument } from "@/lib/api-paragraphs";
import { formatAssignKey } from "@/lib/assign-keys";
import {
  BATCH_MIN_CHARS,
  countByDocument,
  isMatchChecked,
  listCheckedMatches,
  listShownMatches,
  readBatchFocus,
  readCheckAll,
  readShownDocument,
  setAllChecked,
  readBatchParams,
  setOneChecked,
  type BatchFocus,
  type BatchResult,
  type CheckOverrides,
} from "@/lib/batch-model";
import { useI18n } from "@/lib/i18n";
import { BUTTON_ICON } from "@/lib/ui-classes";
import { formatParagraphLabelWithDoc, type ParagraphIndex } from "@/lib/paragraph-model";
import { readReasonLine, type ReasonLine } from "@/lib/suggest-model";
import { useLoaded } from "@/lib/use-loaded";
import { useUiPref } from "@/lib/use-ui-pref";

const NO_OVERRIDES: CheckOverrides = new Map();
const SHOWN_SPLIT_TARGETS = 3; // 줄 단위 후보 한 줄에 보이는 갈 곳 수 - 넘는 것은 "외 n곳"(툴팁에 나머지의 Excel Step No.), 목록이 한 후보로 길어지지 않게

interface BatchTarget {
  id: number;
  label: string;
  title: string;
  /** 줄로 좁혀 보낼 To-be 줄(Same text 긴 섹션) */
  lineIds: readonly number[];
  /** 근거 줄(Similar) - 보여 주기만 */
  reasonIds: readonly number[];
}

/** 후보가 갈 곳 - 문단째는 places(여러 곳이면 모두), 줄 단위는 split 차례 그대로(갈 곳마다의 줄 수는 그리지 않는다 - 오른쪽 총 줄 수와 겹치고 섹션 제목을 줄인다) */
function listBatchTargets(item: ExactMatch): BatchTarget[] {
  const destinations = item.split.length > 0 ? item.split : item.places;
  if (destinations.length === 0) return [{ id: item.target_paragraph_id, label: item.target_label, title: item.target_title, lineIds: [], reasonIds: [] }];
  return destinations.map((split) => ({
    id: split.target_paragraph_id, label: split.target_label, title: split.target_title, lineIds: split.line_ids, reasonIds: split.reason_line_ids,
  }));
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
  onSend: (items: readonly ExactMatch[], params: BatchParams) => void;
  /** 줄을 눌렀다 - 그 As-is 문단으로 커서를 옮기고(Send 탭과 같은 고르기) To-be Tree에서 첫 갈 곳을 보이게 하고 갈 곳마다 선을 잇는다(lib/batch-model.readBatchFocus) */
  onPick: (focus: BatchFocus) => void;
  /** Enter가 부르는 보내기 - 단추와 같은 일. 보낼 수 없거나 판이 숨은 동안(<Activity>)은 null */
  sendRef: Ref<(() => void) | null>;
  /** 위에 서는 갈래 고르기(batch-tab.tsx) */
  switcher?: ReactNode;
  /** 매핑을 다시 읽는다(useAssignData reload - 끝나면 풀린다) - ↻가 부른 뒤 목록도 다시 받는다 */
  onRefresh: () => Promise<void>;
}

export function BatchPanel({ bundleId, revision, asis, tobeIndex, cursorParagraphId, canWrite, isSending, result, onSend, onPick, sendRef, switcher, onRefresh }: BatchPanelProps) {
  const { t } = useI18n();
  const params = readBatchParams(useUiPref("batchHit"), useUiPref("batchMinChars"), useUiPref("batchMeaning"));
  const loaded = useLoaded((signal) => getExactMatches(bundleId, params, signal), `${bundleId}:${revision}:${params.hit}:${params.min_chars}:${params.meaning}`);
  const [overrides, setOverrides] = useState<CheckOverrides>(NO_OVERRIDES);
  const [documentFilter, setDocumentFilter] = useState<number | null>(null);
  const data = loaded.data;
  const [isRefreshing, setRefreshing] = useState(false);
  async function refresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
      loaded.reload();
    }
  }
  const isBusy = isRefreshing || loaded.isLoading;
  const items = data?.items ?? [];
  const shownDocument = readShownDocument(items, documentFilter);
  const shown = listShownMatches(items, shownDocument);
  const checked = listCheckedMatches(shown, overrides);
  const canSend = canWrite && checked.length > 0 && !isSending && !loaded.isLoading;
  const send = () => onSend(checked, params);
  useImperativeHandle<(() => void) | null, (() => void) | null>(sendRef, () => (canSend ? send : null));
  const top = (
    <div className="asg-bat-top">
      <span className="inline-flex min-w-0 items-center gap-2">
        {switcher}
        <InfoTip text={t("assign.batch.intro")} testId="assign-batch-intro" />
      </span>
      <Tooltip label={t("assign.batch.refresh")} align="end">
        <button type="button" className={BUTTON_ICON + " asg-bat-refresh"} aria-label={t("assign.batch.refresh")} disabled={isBusy} data-busy={isBusy ? "" : undefined} data-testid="assign-batch-refresh" onClick={() => void refresh()}>
          <RotateCw size={15} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
    </div>
  );

  if (data === null) {
    return (
      <div className="asg-col-body grid content-start gap-3 p-3" role="tabpanel" aria-label={t("assign.tab.batch")} data-testid="assign-batch">
        {top}
        {loaded.error !== null ? <LoadError error={loaded.error} onRetry={loaded.reload} testId="assign-batch" compact /> : <span className="sk h-24" aria-hidden data-testid="assign-batch-loading" />}
      </div>
    );
  }
  const documentNames = new Map(asis.map((document) => [document.id, document.doc_no || document.title]));
  const byDocument = countByDocument(items);
  const checkAll = readCheckAll(shown, overrides);

  return (
    <div className="asg-bat" role="tabpanel" aria-label={t("assign.tab.batch")} data-testid="assign-batch" data-loading={loaded.isLoading ? "" : undefined}>
      <header className="asg-ihd" data-testid="assign-batch-summary">
        {top}
        <BatchKnobs params={params} isMeaningOn={data.meaning === "on"} />
        {data.counts.ambiguous > 0 && (
          <div className="asg-imeta">
            <span className="asg-pill" data-testid="assign-batch-ambiguous">
              {t("assign.batch.ambiguous", { n: data.counts.ambiguous })}
            </span>
            <InfoTip text={t("assign.batch.ambiguousTip")} testId="assign-batch-ambiguous-tip" />
          </div>
        )}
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
                onChange={(isChecked) => setOverrides(setAllChecked(shown, overrides, isChecked))}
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
                      checked={isMatchChecked(item, overrides)}
                      disabled={!canWrite}
                      ariaLabel={t("assign.batch.checkOne", { key: item.label || item.title })}
                      testId={`assign-batch-check-${item.paragraph_id}`}
                      onChange={(isChecked) => setOverrides(setOneChecked(overrides, item.paragraph_id, isChecked))}
                    />
                    <button type="button" className="asg-bat-go" data-testid={`assign-batch-go-${item.paragraph_id}`} onClick={() => {
                        onPick(readBatchFocus(item, tobeIndex));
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
                      <BatchTags item={item} />
                      <span className="asg-bat-tos" data-testid={`assign-batch-to-${item.paragraph_id}`}>
                        {targets.slice(0, SHOWN_SPLIT_TARGETS).map((target, index) => {
                          const info = tobeIndex.get(target.id);
                          const known = info?.paragraph;
                          const title = known === undefined ? target.title : known.title;
                          // 줄로 좁힌 곳(Q7 A)은 섹션 뒤에 줄 자리, Similar(Q8 A)는 밑에 근거 줄 - 둘 다 Tree의 몇째 줄인지는 추천 카드와 같은 readReasonLine
                          const lines = readReasonLine(info, target.lineIds);
                          const reason = lines === null ? readReasonLine(info, target.reasonIds) : null;
                          return (
                            <span key={target.id} className="asg-bat-dest">
                              <span className="asg-bat-to" data-testid={`assign-batch-to-${item.paragraph_id}-${index}`}>
                                <ArrowRight size={12} strokeWidth={1.75} aria-hidden className="flex-none" />
                                <span className="asg-ellipsis">
                                  {known === undefined ? target.label : formatParagraphLabelWithDoc(target.id, tobeIndex)}
                                  {title !== "" && <span className="text-ink-3"> {title}</span>}
                                </span>
                                {lines !== null && (
                                  <Tooltip label={t("assign.batch.linesTip")}>
                                    <span className="tag asg-bat-lines" data-testid={`assign-batch-lines-${item.paragraph_id}-${index}`}>
                                      {formatLinePlace(lines, t)}
                                    </span>
                                  </Tooltip>
                                )}
                              </span>
                              {reason !== null && (
                                <span className="asg-bat-why" data-reason="" data-testid={`assign-batch-reason-${item.paragraph_id}-${index}`}>
                                  <span className="asg-tcard-ln">{formatLinePlace(reason, t)}</span>
                                  {reason.text}
                                </span>
                              )}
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
            <button type="button" className="btn pri asg-bat-send" disabled={!canSend} data-testid="assign-batch-send" onClick={send}>
              <Send size={15} strokeWidth={1.5} aria-hidden />
              {t("assign.batch.send", { n: checked.length })}
              <kbd>{formatAssignKey("assign")}</kbd>
            </button>
            <span className="asg-bat-hint">{t("assign.batch.undoHint", { key: formatAssignKey("undo") })}</span>
          </div>
        )}
      </footer>
    </div>
  );
}

/** 줄 자리 - "줄 4" · "줄 4–5" · "줄 2, 7"(추천 카드의 근거 줄과 같은 말) */
function formatLinePlace(place: ReasonLine, t: ReturnType<typeof useI18n>["t"]): string {
  return place.from === place.to ? t("assign.recommend.reasonLine", { n: place.from }) : t("assign.recommend.reasonLines", { lines: place.span });
}

/** 후보의 꼬리표 - Similar의 적중률, 여러 곳, 제목만 다름 · 짧은 줄 · 다시 볼 것(서버 값 그대로). Same text 한 곳이면 아무것도 없다 */
function BatchTags({ item }: { item: ExactMatch }) {
  const { t } = useI18n();
  const tags: { id: string; label: string; tip: string; tone?: "warn" }[] = [];
  if (item.kind === "similar") tags.push({ id: "score", label: t("assign.batch.tag.score", { n: item.score }), tip: t("assign.batch.tag.scoreTip", { n: item.score }) });
  if (item.n_places > 1) tags.push({ id: "places", label: t("assign.batch.tag.places", { n: item.n_places }), tip: t("assign.batch.tag.placesTip") });
  for (const flag of item.flags) tags.push({ id: flag, label: t(`assign.batch.tag.${flag}`), tip: t(`assign.batch.tag.${flag}.tip`, { n: BATCH_MIN_CHARS.basis }), ...(flag === "check" ? { tone: "warn" as const } : {}) });
  if (tags.length === 0) return null;
  return (
    <span className="asg-bat-tags" data-testid={`assign-batch-tags-${item.paragraph_id}`}>
      {tags.map((tag) => (
        <Tooltip key={tag.id} label={tag.tip}>
          <span className="tag asg-bat-tag" data-tone={tag.tone} data-testid={`assign-batch-tag-${item.paragraph_id}-${tag.id}`}>
            {tag.label}
          </span>
        </Tooltip>
      ))}
    </span>
  );
}
