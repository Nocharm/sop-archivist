// Send 탭 인스펙터의 SUGGESTED 칸(사용자 결정 2026-12-05 D18 · D19 · D20) - 고른 As-is 문단의 To-be 문단 후보 셋을 흰 카드 + 점선 테로(아직 저장 안 됨) 보인다:
// 번호 · 경로 · 제목 · 둘째 줄 · 근거 꼬리표. 점수는 서버가 보내지 않는다 - 차례가 순위다. 둘째 줄은 서버가 고른 근거 줄(그 문단 본문에서 As-is와 가장 겹친 줄,
// 사용자 결정 2026-12-15 줄 추천 Q1 - 앞에 Tree의 몇째 줄인지), 근거가 없으면 첫 본문 줄 - 늘 첫 줄이면 순위가 맞아도 엉뚱해 보였다.
// 카드 누르기 · 1 · 2 · 3 · ↑ ↓ = 가리킴(실선 테 + 글 3줄 + Enter 표시), 카드 두 번 누르기 · 같은 숫자 한 번 더 = 보내기(lib/suggest-model.ts, 사용자 결정 2026-12-16). 처음엔 1을 가리킨다.
// 근거 줄에 올리면(사용자 결정 2026-12-15 줄 추천 시안 2) 부르는 쪽에 알리고(onReasonHover - To-be Tree의 근거 줄 꼬리표 · 선 끝이 따른다), 긴 문단 카드
// (서버 can_send_lines, Q3 B · Q4 A)는 근거 줄 오른쪽 끝에 줄 보내기 단추가 뜬다 - 평소엔 숨고, 누르면 가리켜 Enter 표시가 단추로 옮겨 가고 근거 줄로 보낸다(줄 대상).
// 카드와 단추는 따로 누르는 단추다(단추 안에 단추를 두지 않는다 - 단추는 카드 위에 겹쳐 선다). L 글쇠는 없다(시안 2 메모).
// 칸 머리는 바로 뜨고, 목록 자리에서 점 넷이 움직이다가 목록이 페이드로 나타난다(D19 - 늦춤은 revealMs, 문단마다 다시 - 부르는 쪽이 문단 id를 key로 준다).
// AI 보조 순위(N12)가 켜져 있으면 AI 순위가 도착한 뒤 AI 꼬리표 후보가 앞에 오고, AI가 삭제될 듯하다고 한 문단에는 Deleted? 칩이 선다
// (누르면 Deleted로 보낸다 - 사람이 눌러야 삭제다). 고른 문단의 AI 순위를 기다리는 동안은 글 추천 목록을 먼저 보이지 않고 점 넷과 "AI ranking…"만 둔다
// (사용자 요청 2026-12-05 P4 - 판정은 lib/suggest-model.ts isAiRankWaiting, 그동안 글쇠 · 단추는 판이 막는다). 오래 걸리면 "글자 추천 먼저 보기" 단추가 뜨고(사용자 결정 2026-12-16 - 저절로 바뀌지 않는다), 눌러 본 동안은 칸 머리에 작은 표시가 남는다.
// 카드 아래에는 가리킨 추천 하나의 그림(As-is 용지 → To-be 용지, 사용자 결정 2026-12-30)이 늘 같은 높이의 자리에 선다 - 카드 안에 두면 앞 카드의 그림이 접히며 누른 카드가 밀려
// 두 번 누르기가 빗나간다. 문서 번호는 문서가 바뀌는 카드 위에 한 번만 적는다.
// 저장된 대상이 있는 문단은 추천을 저절로 받지 않고 목록 자리에 Get suggestions 단추 하나만 둔다 - 누르면 그때 받는다(사용자 요청 2026-12-06, 판정 suggest-model.isSuggestAuto).
"use client";

import { CornerDownRight, Lightbulb, MousePointerClick, Sparkles } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { AiModelChip, AiSwitchMark, formatSelectorLabel } from "@/components/ai-model-chip";
import { DocPicture, type ShowParagraph } from "@/components/assign/doc-picture";
import { EmptyState } from "@/components/ui/empty-state";
import { Tooltip } from "@/components/ui/tooltip";
import { WaitingDots } from "@/components/ui/waiting-dots";
import type { RecommendCandidate } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { formatParagraphLabel, listBodyLines, type ParagraphIndex, type ParagraphInfo } from "@/lib/paragraph-model";
import { PICTURE_PX, planPicture } from "@/lib/received-model";
import { SUGGEST_LIMIT, hasLineSlot, readReasonLine, type SuggestPart } from "@/lib/suggest-model";
import type { AiModelChoice } from "@/lib/use-ai-model-choice";

interface RecommendListProps {
  /** 고른 문단의 후보(셋까지) - 추천이 없으면 빈 목록 */
  candidates: readonly RecommendCandidate[];
  /** 추천을 받지 못했다 */
  failed: boolean;
  /** 다시 받는 중 - 보이는 후보는 앞 답의 것이라 흐리게 두고 누를 수 없게 한다(글쇠도 듣지 않는다 - 판이 막는다). 후보가 아직 없으면 점 넷만 */
  loading: boolean;
  /** 저장된 대상이 있는 문단이라 아직 받지 않았다 - 목록 대신 Get suggestions 단추 */
  askNeeded: boolean;
  /** Get suggestions를 눌렀다 */
  onAsk: () => void;
  /** 보이는 가리킴(실선 테 · Enter가 갈 카드) - 없으면 null(나무에서 고른 To-be 문단이 Enter를 받는다) */
  pointed: number | null;
  /** 사람이 가리킨 카드 - 두 번 누르거나 같은 숫자를 한 번 더 누르면 보낸다 */
  armed: number | null;
  /** 사람이 가리킨 카드의 줄 보내기 단추를 가리킨다 - 단추가 떠 있고 Enter 표시가 단추로 간다 */
  armedLines: boolean;
  /** 근거 줄(또는 그 줄 보내기 단추)에 마우스 · 포커스가 들어왔다(카드 차례) · 나갔다(null) */
  onReasonHover: (index: number | null) => void;
  /** 목록이 나타나기까지(ms, D19) */
  revealMs: number;
  /** 고른 As-is 문단 - 그림의 왼쪽 용지 */
  source: ParagraphInfo;
  /** To-be Tree에서 고른 문단 - 가리킨 카드가 없으면 Enter가 여기로 가니 그림도 여기를 그린다 */
  pickedTargetId: number | null;
  /** 그림 속 문단을 눌렀다 - 그 Tree가 그 자리로 간다 */
  onShow: ShowParagraph;
  /** To-be 문단 색인 */
  tobeIndex: ParagraphIndex;
  disabled: boolean;
  /** AI가 이 문단은 삭제될 듯하다고 했다 - Deleted? 칩 */
  deletedHint: boolean;
  /** 이 문단의 AI 순위 작업이 대기 · 실행 중 - 글자 추천을 먼저 보는 동안 칸 머리의 작은 표시 */
  aiPending: boolean;
  /** 이 문단의 AI 순위를 기다린다 - 목록 대신 점 넷과 "AI ranking…"(P4) */
  aiWaiting: boolean;
  /** 글자 추천 먼저 보기를 눌렀다 - 기다림이 길어지기 전에는 null(단추 없음) */
  onSkipAiWait: (() => void) | null;
  /** 카드나 그 근거 줄의 줄 보내기 단추를 눌렀다 - 한 번은 가리키고 두 번 누르기(isDouble)면 보낸다(lib/suggest-model.ts pressSuggestion) */
  onPress: (index: number, part: SuggestPart, isDouble: boolean) => void;
  /** Deleted? 칩 - 이 문단을 Deleted로 보낸다 */
  onDeletedHint: () => void;
  /** AI 순위 모델 고르기 - AI 순위가 꺼졌으면 null(칩 없음) */
  aiModelChoice: AiModelChoice | null;
  /** 이 문단의 AI 꼬리표 · Deleted?를 낸 모델 - AI가 보탠 것이 없으면 빈 값 */
  aiModel: string;
  /** 먼저 불렀지만 답하지 못해 aiModel이 대신 순위를 매겼다 - 넘기지 않았으면 빈 값(칩 앞에 전환 표시) */
  aiSwitchedFrom: string;
  /** 고른 줄 글로 낸 추천 - 칸 머리에 "고른 줄 기준"(사용자 결정 2026-12-14) */
  byLines: boolean;
}

export function RecommendList(props: RecommendListProps) {
  const { candidates, failed, loading, askNeeded, onAsk, pointed, armed, armedLines, revealMs, tobeIndex, disabled, deletedHint, aiPending, aiWaiting, onSkipAiWait, onPress, onDeletedHint, aiModelChoice, aiModel, aiSwitchedFrom, onReasonHover, source, pickedTargetId, onShow } = props;
  const { t } = useI18n();
  // 근거 줄에 올린 카드 - 단추를 띄우는 것은 이 값 하나(부르는 쪽도 같은 값을 받아 Tree를 칠한다). 근거 줄과 그 위에 겹친 단추가 한 구역이라
  // 둘 사이를 오갈 때 꺼졌다 켜지지 않게 pointerover로 구역 안인지 읽는다
  const [hovered, setHovered] = useState<number | null>(null);
  const setHover = (next: number | null) => {
    if (next === hovered) return;
    setHovered(next);
    onReasonHover(next);
  };
  // 마우스로 다른 카드를 가리켜도 펼쳐 둔 카드(글 3줄)는 접지 않는다 - 위 카드가 접히면 누른 카드가 밀려 올라가 두 번 누르기의 둘째가 옆 카드에 떨어진다
  const [keptOpen, setKeptOpen] = useState<readonly number[]>([]);
  const pressOnce = (index: number, part: SuggestPart) => {
    const open = pointed === null ? undefined : candidates[pointed]?.paragraph_id;
    if (open !== undefined && !keptOpen.includes(open)) setKeptOpen([...keptOpen, open]);
    onPress(index, part, false);
  };
  const aiBy = aiModel === "" ? "" : t("ai.chip.by", { model: formatSelectorLabel(aiModelChoice?.models ?? null, aiModel) });
  const cards = candidates.slice(0, SUGGEST_LIMIT);
  const isWaiting = !askNeeded && loading && cards.length === 0;
  const isRanking = !askNeeded && aiWaiting;
  const deletedChip = deletedHint && (
    <div className="flex items-center gap-2">
      <Tooltip label={aiBy === "" ? t("assign.recommend.deletedHintTip") : `${t("assign.recommend.deletedHintTip")} · ${aiBy}`} align="start">
        <button type="button" className="schip schip-btn" data-tone="danger" disabled={disabled || loading} data-testid="assign-recommend-deleted" onClick={onDeletedHint}>
          {t("assign.recommend.deletedHint")}
        </button>
      </Tooltip>
    </div>
  );
  const keys = ["pick_1", "pick_2", "pick_3"] as const;
  // 가리킨 추천의 그림 - 같은 문서의 다른 추천은 그 용지 안에 번호와 함께. 가리킨 카드가 없으면 Tree에서 고른 문단, 그것도 없으면(이전에 보낸 곳을 가리킴) 자리만 둔다
  const infos = cards.flatMap((candidate) => tobeIndex.get(candidate.paragraph_id) ?? []);
  const pointedId = pointed === null ? pickedTargetId : cards[pointed]?.paragraph_id;
  const pointedInfo = pointedId === null || pointedId === undefined ? undefined : tobeIndex.get(pointedId);
  const picture = pointedInfo === undefined ? null : planPicture(source, [pointedInfo], pointedInfo.paragraph.id, infos);
  const pictureSlot = cards.length > 0 && (
    <div className="asg-pic-slot" data-loading={loading ? "" : undefined} data-testid="assign-picture-slot" style={{ height: PICTURE_PX.view }}>
      {picture === null || pointedInfo === undefined ? (
        <p>{t("assign.picture.empty")}</p>
      ) : (
        <DocPicture key={pointedInfo.paragraph.id} plan={picture} testId="assign-picture" onShow={onShow} line="draft" numbers={new Map(cards.map((candidate, index) => [candidate.paragraph_id, formatAssignKey(keys[index])]))} />
      )}
    </div>
  );
  // 한 번 누르고 멈춘 사람에게만 - CSS가 0.5초 뒤에 펼친다(빠른 두 번 누르기에는 보이지 않는다, 사용자 결정 2026-12-29)
  const againHint = (
    <span className="asg-again" data-testid="assign-recommend-again">
      {t("assign.recommend.again")}
    </span>
  );
  let body;
  // 추천은 읽기만 하니 쓸 수 없는 사람도 받는다(disabled를 따르지 않는다)
  if (askNeeded)
    body = (
      <div className="flex">
        <button type="button" className="btn" data-testid="assign-recommend-ask" onClick={onAsk}>
          <Lightbulb size={14} strokeWidth={1.5} aria-hidden />
          {t("assign.recommend.ask")}
        </button>
      </div>
    );
  else if (isRanking)
    body = (
      <div className="asg-await" data-testid="assign-recommend-ai-wait">
        <WaitingDots waiting testId="assign-recommend-waiting" label={t("assign.recommend.aiRanking")} />
        <span aria-hidden>{t("assign.recommend.aiRanking")}</span>
        {onSkipAiWait !== null && (
          <button type="button" className="btn" data-testid="assign-recommend-ai-skip" onClick={onSkipAiWait}>
            {t("assign.recommend.aiSkip")}
          </button>
        )}
      </div>
    );
  else if (isWaiting) body = <WaitingDots waiting testId="assign-recommend-waiting" label={t("assign.recommend.finding")} />;
  else if (cards.length === 0)
    body = deletedChip || (
      <EmptyState
        icon={MousePointerClick}
        compact
        testId={failed ? "assign-recommend-failed" : "assign-recommend-empty"}
        title={t(failed ? "assign.recommend.failedTitle" : "assign.recommend.emptyTitle")}
        body={t("assign.recommend.emptyBody", { key: formatAssignKey("assign") })}
      />
    );
  else
    body = (
      <div className="asg-sbody">
        <WaitingDots waiting={false} label={t("assign.recommend.finding")} />
        <div className="asg-sreveal">
          <ol className="asg-slist" aria-busy={loading} data-testid="assign-recommend" data-loading={loading ? "" : undefined} data-hv-pane="send">
            {cards.map((candidate, index) => {
              const info = tobeIndex.get(candidate.paragraph_id);
              // 카드의 둘째 줄 - 근거 줄, 없으면 To-be 문단의 대표 줄 다음 첫 내용 줄
              const reason = readReasonLine(info, candidate.reason_line_ids);
              const firstText = reason !== null || info === undefined ? "" : (listBodyLines(info, false).find((line) => line.is_content)?.text ?? "");
              const isPointed = index === pointed;
              // 줄 보내기 단추 - 서버가 긴 문단이라 정한 카드에서 근거 줄이 Tree에 보일 때만(근거 줄 글이 카드 둘째 줄에 있다)
              const slot = reason !== null && hasLineSlot(candidate) ? reason : null;
              const isLinesPointed = slot !== null && index === armed && armedLines;
              const isHot = reason !== null && hovered === index;
              const isNewDoc = info !== undefined && info.document.id !== (index === 0 ? undefined : tobeIndex.get(cards[index - 1].paragraph_id)?.document.id);
              const step = formatParagraphLabel(candidate.paragraph_id, tobeIndex);
              const title = info?.paragraph.title ?? "";
              return (
                <li
                  key={candidate.paragraph_id}
                  className="asg-tcard-li"
                  onPointerOver={(event) => setHover(reason !== null && event.target instanceof Element && event.target.closest("[data-reason-zone]") !== null ? index : null)}
                  onPointerLeave={() => setHover(null)}
                >
                  {isNewDoc && (
                    <div className="asg-doc-h" data-testid={`assign-recommend-${index + 1}-doc`}>
                      <b>{info.document.doc_no || info.document.title}</b>
                      {info.document.doc_no !== "" && (
                        <span className="asg-ellipsis" data-tip={info.document.title} data-tip-clip="">
                          {info.document.title}
                        </span>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    className="asg-tcard"
                    data-kind="sug"
                    data-pointed={isPointed ? "" : undefined}
                    data-armed={index === armed ? "" : undefined}
                    data-open={keptOpen.includes(candidate.paragraph_id) ? "" : undefined}
                    data-slot={slot !== null ? "" : undefined}
                    disabled={disabled || loading}
                    data-testid={`assign-recommend-${index + 1}`}
                    data-node={candidate.paragraph_id}
                    // 호버 연결(hv4) - 올리거나 키보드로 가면 Tree의 그 To-be 문단을 짚는다
                    data-hv={`n:${candidate.paragraph_id}`}
                    onClick={() => pressOnce(index, "card")}
                    onDoubleClick={() => onPress(index, "card", true)}
                  >
                    <kbd className="asg-tcard-n">{formatAssignKey(keys[index])}</kbd>
                    <span className="asg-tcard-name">
                      {step !== title && <code>{step}</code>}
                      {title}
                    </span>
                    <span className="asg-tcard-k">
                      {candidate.basis.map((basis) => {
                        const tag = (
                          <span key={basis} className="tag" data-testid={`assign-recommend-${index + 1}-${basis}`}>
                            {t(`assign.recommend.basis.${basis}`)}
                          </span>
                        );
                        // AI 꼬리표에는 낸 모델을 툴팁으로 - 같은 To-be 후보라도 모델마다 순위가 다를 수 있다
                        return basis === "ai" && aiBy !== "" ? (
                          <Tooltip key={basis} label={aiBy}>
                            {tag}
                          </Tooltip>
                        ) : (
                          tag
                        );
                      })}
                      {index === armed && !loading && !isLinesPointed && againHint}
                      {isPointed && !loading && !isLinesPointed && <kbd data-testid="assign-recommend-enter">{formatAssignKey("assign")}</kbd>}
                    </span>
                    {reason !== null ? (
                      <span className="asg-tcard-s" data-reason="" data-reason-zone="" data-hot={isHot || isLinesPointed ? "" : undefined} data-testid={`assign-recommend-${index + 1}-reason`}>
                        {/* 줄 꼬리표 툴팁 - 근거 줄을 누가 골랐나(AI는 낸 모델까지, 줄까지 고르기를 켠 때만) */}
                        <Tooltip label={candidate.reason_by_ai === true ? (aiBy === "" ? t("assign.recommend.reasonByAi") : `${t("assign.recommend.reasonByAi")} · ${aiBy}`) : t("assign.recommend.reasonByText")} align="start">
                          <span className="asg-tcard-ln" data-by-ai={candidate.reason_by_ai === true ? "" : undefined}>
                            {reason.from === reason.to ? t("assign.recommend.reasonLine", { n: reason.from }) : t("assign.recommend.reasonLines", { lines: reason.span })}
                          </span>
                        </Tooltip>
                        {reason.text}
                      </span>
                    ) : (
                      firstText !== "" && <span className="asg-tcard-s">{firstText}</span>
                    )}
                  </button>
                  {slot !== null && (
                    <button
                      type="button"
                      className="asg-tsend"
                      data-reason-zone=""
                      data-shown={isHot || isLinesPointed ? "" : undefined}
                      data-on={isLinesPointed ? "" : undefined}
                      aria-pressed={isLinesPointed}
                      disabled={disabled || loading}
                      data-testid={`assign-recommend-${index + 1}-lines`}
                      data-hv={`n:${candidate.paragraph_id}`}
                      // 글쇠로 온 사람에게도 뜬다 - 포커스가 구역 안이면 올린 것과 같다
                      onFocus={() => setHover(index)}
                      onBlur={() => setHover(null)}
                      onClick={() => pressOnce(index, "lines")}
                      onDoubleClick={() => onPress(index, "lines", true)}
                    >
                      <CornerDownRight size={13} strokeWidth={1.5} aria-hidden />
                      <span className="asg-tsend-t">{slot.from === slot.to ? t("assign.recommend.sendLine", { n: slot.from }) : t("assign.recommend.sendLines", { lines: slot.span })}</span>
                      {isLinesPointed && !loading && againHint}
                      {isLinesPointed && !loading && <kbd data-testid="assign-recommend-enter">{formatAssignKey("assign")}</kbd>}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {deletedChip}
          {pictureSlot}
        </div>
      </div>
    );
  return (
    <section className="asg-isec" style={{ "--asg-reveal": `${revealMs}ms` } as CSSProperties} aria-label={t("assign.recommend.title")}>
      <h3 className="asg-ish">
        {t("assign.recommend.title")}
        {cards.length > 0 && <b>{cards.length}</b>}
        {props.byLines && <span className="asg-ish-basis" data-testid="assign-recommend-by-lines">{t("assign.recommend.byLines")}</span>}
        {aiPending && !aiWaiting && (
          <span className="asg-ish-ai" data-testid="assign-recommend-ai-pending">
            <Sparkles size={12} strokeWidth={1.5} aria-hidden />
            {t("assign.recommend.aiPending")}
          </span>
        )}
        {/* 기다리는 동안은 자리만 - 답이 온 순간 안내 줄이 끼어들어 점 넷이 밀리지 않게. 글은 목록과 함께 나타난다 */}
        {(cards.length > 0 || isWaiting || isRanking) && <span className="asg-ish-hint" data-reveal="" data-waiting={isWaiting || isRanking ? "" : undefined} data-own-line={aiModelChoice !== null ? "" : undefined}>{t("assign.recommend.hint", { keys: keys.map(formatAssignKey).join(" · "), enter: formatAssignKey("assign") })}</span>}
        {aiModelChoice !== null && (
          <span className="ml-auto inline-flex items-center gap-1">
            {aiModel !== "" && aiSwitchedFrom !== "" && (
              <AiSwitchMark from={formatSelectorLabel(aiModelChoice.models, aiSwitchedFrom)} model={formatSelectorLabel(aiModelChoice.models, aiModel)} tipKey="ai.switched.rank" testId="assign-recommend-ai-switched" />
            )}
            <AiModelChip choice={aiModelChoice} testId="assign-recommend-ai-model" />
          </span>
        )}
      </h3>
      {body}
    </section>
  );
}
