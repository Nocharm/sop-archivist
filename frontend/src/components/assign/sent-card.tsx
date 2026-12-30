// Send 탭 인스펙터의 ✓ SENT TO 칸 - 고른 줄이 든 보낸 곳 카드. 결과 표의 한 행처럼 같은 줄이 간 To-be는 카드 하나에 모은다(사용자 결정 2026-12-30, 표의 줄 나누기
// 설정과 상관없이 늘): 문서마다 번호 · 제목 한 번, 그 아래 간 섹션마다 번호 필과 제목 한 줄(올리면 첫 줄 · × 빼기), 간 곳이 하나면 첫 줄까지. 번호를 누르면 To-be Tree가 그 섹션으로
// 가고 카드 안에 그림(As-is 용지 → 간 곳 모두)이 열린다 - 한 번에 하나, 다시 누르면 닫힌다(사용자 결정 2026-12-30). 그 아래 Excel에 나가는
// 두 칸 Change summary · Justification(text-block.tsx - 결과 표의 칸 모양, 고르기는 플라이아웃 · 쓰기는 비교를 보는 창). To-be마다 글이 다르면 어느 자리의 글인지 앞에 적는다.
// 카드가 둘 이상이면(줄을 나눠 보냈다) 어느 As-is 줄의 것인지 적고, 글쇠는 마지막으로 만진 카드(없으면 맨 위)가 듣는다. 보낸 것이 없고 위에서 물려받았으면 그 대상을 흐린 칩으로
// 보인다. 판정은 모두 서버 값이다(G15).
"use client";

import { Check, ChevronDown, ChevronRight, Sparkles, TriangleAlert, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { DocPicture, type ShowParagraph } from "@/components/assign/doc-picture";
import { StatusChip } from "@/components/assign/status-chip";
import { Segments, TextBlock } from "@/components/assign/text-block";
import { Tooltip } from "@/components/ui/tooltip";
import type { MappingRow, PickField, ResolvedTarget, RowCard } from "@/lib/api-assign";
import { describeTargets } from "@/lib/assign-model";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import type { ParagraphIndex, ParagraphInfo } from "@/lib/paragraph-model";
import { describePlaces, groupPlaces, readPlaceLabel, type PlaceLabel } from "@/lib/place-label";
import { planPicture } from "@/lib/received-model";
import { describeCardState, groupRowCards, hasAsisLines, listBlankCards, listPlaceTexts, listRemovableIds, type CardGroup, type CardPanel, type CardRef } from "@/lib/row-card-model";

/** 카드가 여는 것들 - 플라이아웃과 창은 배정 판이 하나씩 그린다(assign-board.tsx) */
export interface CardActions {
  panel: CardPanel | null;
  /** 글쇠가 듣는 카드 */
  activeCardId: number | null;
  onTouch: (cardId: number) => void;
  onPick: (card: CardRef, field: PickField) => void;
  onEdit: (card: CardRef, field: PickField) => void;
  /** 비교를 보며 쓰는 창 - 읽기만 하는 사람에게는 비교만 */
  onCompare: (cardId: number, field: PickField) => void;
  /** ⚠ - 글은 그대로 두고 지금 글을 보고 둔 것으로 */
  onKeep: (cardId: number) => void;
  onRemove: (mappingIds: number[]) => void;
  /** 섹션 번호나 그림 속 문단을 눌렀다 - 그 Tree만 그 섹션으로 간다(고른 것과 보낸 것은 그대로) */
  onShow: ShowParagraph;
}

interface SentCardsProps {
  cards: readonly RowCard[];
  /** 매핑 행 - × 빼기가 지울 행을 가른다 */
  rows: ReadonlyMap<number, MappingRow>;
  /** 고른 As-is 문단과 줄(문단을 골랐으면 빈 목록) */
  source: ParagraphInfo;
  lineIds: readonly number[];
  /** 카드가 없을 때 위에서 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  tobeIndex: ParagraphIndex;
  /** 방금 글쇠로 보낸 To-be 문단 - 그 카드가 한 번 떠오르고 ✓가 튄다(넘어가기 전 확정 표시) */
  confirmedTargetId?: number | null;
  canWrite: boolean;
  actions: CardActions;
}

export type CardPlace = PlaceLabel & { removable: number[] };

export function SentCards({ cards, rows, source, lineIds, inherited, tobeIndex, confirmedTargetId = null, canWrite, actions }: SentCardsProps) {
  const { t } = useI18n();
  // 그림을 연 자리(매핑 id) - 카드가 여럿이어도 그림은 하나
  const [openPlace, setOpenPlace] = useState<number | null>(null);
  if (cards.length === 0) {
    if (inherited.length === 0) return null;
    const via = inherited[0].via === "document" ? "document" : "paragraph";
    return (
      <div className="grid gap-1" data-testid="assign-targets-inherited">
        <p className="text-xs text-ink-3">{t(`assign.targets.inherited.${via}`)}</p>
        <StatusChip chip={{ ...describeTargets(inherited, tobeIndex), inherited: via, isPending: false }} testId="assign-targets-inherited-chip" t={t} />
      </div>
    );
  }
  const groups = groupRowCards(cards);
  return (
    <ul className="grid gap-1.5" data-testid="assign-targets" data-hv-pane="send">
      {groups.map((group) => (
        <SentCard
          key={group.id}
          group={group}
          places={group.cards.map((card) => ({ ...readPlaceLabel(card, tobeIndex, t("assign.deleted")), removable: listRemovableIds(card, rows, lineIds) }))}
          from={groups.length < 2 ? null : describeCardLines(group.merged, source)}
          isFoldable={groups.length > 1}
          isConfirmed={confirmedTargetId !== null && group.cards.some((card) => card.target_paragraph_id === confirmedTargetId)}
          canWrite={canWrite}
          actions={actions}
          source={source}
          tobeIndex={tobeIndex}
          openPlace={openPlace}
          onOpenPlace={setOpenPlace}
        />
      ))}
    </ul>
  );
}

/** 카드가 둘 이상일 때 어느 As-is 줄의 카드인지 - 첫 줄의 글과 나머지 줄 수 */
function describeCardLines(card: RowCard, source: ParagraphInfo): { text: string; more: number } | null {
  const first = source.lines.find((line) => line.id === card.line_ids[0]);
  return first === undefined ? null : { text: first.text, more: card.line_ids.length - 1 };
}

interface SentCardProps {
  /** New 탭의 카드(new-decided.tsx) - ✓ 자리가 여럿 고르기 단추가 된다 */
  pick?: { isOn: boolean; label: string; onToggle: () => void };
  /** 칩 줄 맨 앞의 꼬리표 - 바뀜 칩이 없는 카드(새로 더함)의 자리 */
  tag?: ReactNode;
  /** 카드를 눌렀다(누를 때마다), 또는 글쇠로 다른 카드에서 왔다 - 글쇠가 이 카드로 오는 것과 별개로 할 일 */
  onTouch?: () => void;
  /** 카드가 여럿인 Send 칸 - Change summary · Justification 두 칸을 접어 두고 볼 때만 편다(극단 자료 점검 2026-12-12, 1080에서 카드 1장 → 3장) */
  isFoldable?: boolean;
  group: CardGroup;
  /** 보낸 곳들 - group.cards와 같은 차례 */
  places: readonly CardPlace[];
  from: { text: string; more: number } | null;
  isConfirmed: boolean;
  canWrite: boolean;
  actions: CardActions;
  /** 그림의 왼쪽 용지 - New 탭의 카드는 As-is가 없어 그림도 없다 */
  source?: ParagraphInfo;
  tobeIndex?: ParagraphIndex;
  /** 그림을 연 자리 */
  openPlace?: number | null;
  onOpenPlace?: (cardId: number | null) => void;
}

export function SentCard({ group, places, from, isConfirmed, canWrite, actions, pick, tag, onTouch, isFoldable = false, source, tobeIndex, openPlace = null, onOpenPlace }: SentCardProps) {
  const { t } = useI18n();
  const card = group.merged;
  const testId = `assign-target-${group.id}`;
  const chip = describeCardState(card);
  const hasKeys = actions.activeCardId === group.id;
  const isOne = places.length === 1;
  const docs = groupPlaces(places);
  const summary = card.change_summary;
  const [isUnfolded, setIsUnfolded] = useState(false);
  // 이 카드의 두 칸 플라이아웃이 열리면(글쇠로도 연다 - 붙을 자리가 있어야 한다) 편 채로 둔다 - 고른 글이 닫힌 뒤에도 보이게. 요약이 낡았다는 알림이 있으면 접지 않는다
  const isFieldPanelOpen = actions.panel?.card === group.id;
  if (isFieldPanelOpen && !isUnfolded) setIsUnfolded(true);
  const isForcedOpen = isFieldPanelOpen || summary?.stale === true;
  const isFolded = isFoldable && !isUnfolded && !isForcedOpen;
  const foldLabel = card.state !== null ? `${t("assign.card.summary")} · ${t("assign.extra.title")}` : t("assign.extra.title");
  const hasEmptyField = card.no_change_summary || card.no_justification; // 서버 판정(G15) - Match 시트의 주황 점과 같은 값
  const opened = places.find((place) => place.cardId === openPlace);
  const picture =
    source === undefined || tobeIndex === undefined || opened === undefined || opened.paragraphId === null ? null
    : planPicture(source, places.flatMap((place) => (place.paragraphId === null ? [] : (tobeIndex.get(place.paragraphId) ?? []))), opened.paragraphId);
  const onCompare = (field: PickField) => (card.state === null || !hasAsisLines(card) ? undefined : () => actions.onCompare(group.id, field));

  /** 섹션 번호 하나 - 누르면 To-be Tree가 그 섹션으로 가고 그림이 열리거나 닫히고(New 탭은 카드를 누르면 이미 간다), 올리거나 포커스가 가면 ×(To-be마다 하나씩 뺀다) */
  function renderStep(place: CardPlace) {
    const { paragraphId } = place;
    const canShow = paragraphId !== null && onTouch === undefined;
    const tip = !isOne ? place.firstText : canShow ? t("assign.targets.show") : "";
    return (
      <span className="asg-step" data-tip={tip === "" ? undefined : tip} data-tip-side="below" data-testid={`assign-place-${place.cardId}`} data-open={place.cardId === openPlace ? "" : undefined} data-hv={isOne || place.paragraphId === null ? undefined : `n:${place.paragraphId}`}>
        {canShow ? (
          <button type="button" className="asg-step-go" aria-label={`${place.step} - ${t("assign.targets.show")}`} aria-expanded={onOpenPlace === undefined ? undefined : place.cardId === openPlace} data-testid={`assign-target-${place.cardId}-show`} onClick={() => {
            actions.onShow("tobe", paragraphId);
            onOpenPlace?.(place.cardId === openPlace ? null : place.cardId);
          }}>
            {place.step}
          </button>
        ) : (
          place.step
        )}
        {canWrite && place.removable.length > 0 && (
          <button type="button" className="asg-step-x" aria-label={`${t("assign.targets.remove")} - ${place.path}`} data-tip={t("assign.targets.remove")} data-tip-side="below" data-testid={`assign-target-${place.cardId}-remove`} onClick={() => actions.onRemove(place.removable)}>
            <X size={11} strokeWidth={2.25} aria-hidden />
          </button>
        )}
      </span>
    );
  }

  const readPlaceName = (cardIds: readonly number[]) => describePlaces(places.filter((place) => cardIds.includes(place.cardId)), docs.length === 1);

  /** 두 칸의 글 - To-be마다 다르거나 써야 하는데 빈 곳이 있으면 어느 자리의 글인지 앞에 단다 */
  function renderText(field: PickField): ReactNode | null {
    const texts = listPlaceTexts(group.cards, field);
    if (texts.length === 0) return null;
    const read = (item: (typeof texts)[number]) => (item.segments === null ? item.text : <Segments segments={item.segments} />);
    const blanks = listBlankCards(group.cards, field);
    if (texts.length === 1 && blanks.length === 0) return read(texts[0]);
    return (
      <dl className="asg-tf-each">
        {texts.map((item) => (
          <div key={item.cardIds[0]}>
            <dt>{readPlaceName(item.cardIds)}</dt>
            <dd>{read(item)}</dd>
          </div>
        ))}
        {blanks.length > 0 && (
          <div data-testid={`${testId}-${field}-blank`}>
            <dt>{readPlaceName(blanks.map((item) => item.id))}</dt>
            <dd data-none="">
              <i className="sv-todo" aria-hidden />
              {t("assign.card.notWritten")}
            </dd>
          </div>
        )}
      </dl>
    );
  }

  const status = (chip !== null || tag !== undefined || card.line_ids.length > 1) && (
      <div className="asg-tcard-st">
        {tag}
        {chip !== null && (
          <span className="asg-chip pill asg-same" data-state={chip.tone} data-testid={`${testId}-unchanged`}>
            <span className="asg-chip-text">{t(chip.labelKey)}</span>
            {chip.byHuman && (
              <span className="asg-chip-from" data-testid={`${testId}-unchanged-human`}>
                {t("assign.unchanged.byHuman")}
              </span>
            )}
          </span>
        )}
        {card.line_ids.length > 1 && (
          <span className="text-ink-3" data-testid={`${testId}-together`}>
            {t("assign.card.together", { n: card.line_ids.length })}
          </span>
        )}
      </div>
    );

  return (
    <li
      className="asg-tcard hover-row"
      data-kind="sent"
      data-tone={card.target_kind}
      data-picked={pick === undefined ? undefined : String(pick.isOn)}
      data-confirmed={isConfirmed ? "" : undefined}
      data-testid={testId}
      // 호버 연결(hv3) - 보낸 곳 카드에 올리면 Tree의 그 To-be 문단을 짚는다
      data-hv={isOne && places[0].paragraphId !== null ? `n:${places[0].paragraphId}` : undefined}
      onPointerDown={() => {
        onTouch?.();
        actions.onTouch(group.id);
      }}
      onFocus={() => {
        if (!hasKeys) onTouch?.();
        actions.onTouch(group.id);
      }}
    >
      {pick === undefined ? (
        <span className="asg-tcard-n" aria-hidden>
          <Check size={11} strokeWidth={3} />
        </span>
      ) : (
        <button type="button" role="checkbox" className="asg-tcard-n" aria-checked={pick.isOn} aria-label={pick.label} disabled={!canWrite} data-testid={`${testId}-pick`} onClick={pick.onToggle}>
          <Check size={11} strokeWidth={3} aria-hidden />
        </button>
      )}
      <div className="asg-docs" data-testid={`${testId}-label`}>
        {docs.map((doc, at) => (
          <section key={doc.places[0].cardId} className="asg-doc">
            {(doc.docNo !== "" || (at === 0 && status !== false)) && (
              <div className="asg-doc-h">
                {doc.docNo !== "" && <b>{doc.docNo}</b>}
                {doc.docTitle !== "" && (
                  <span className="asg-ellipsis" data-tip={doc.docTitle} data-tip-clip="">
                    {doc.docTitle}
                  </span>
                )}
                {at === 0 && status}
              </div>
            )}
            {doc.places.map((place) => (
              <div key={place.cardId} className="asg-steps">
                {renderStep(place)}
                {place.title !== "" && place.title !== place.step && <b className="asg-step-t">{place.title}</b>}
              </div>
            ))}
          </section>
        ))}
        {isOne && places[0].firstText !== "" && <span className="asg-tcard-s">{places[0].firstText}</span>}
      </div>
      {picture !== null && opened !== undefined && (
        <div className="asg-tcard-pic">
          <DocPicture key={opened.cardId} plan={picture} testId="assign-sent-picture" onShow={actions.onShow} line="saved" />
        </div>
      )}
      <div className="asg-tcard-more">
        {from !== null && (
          <p className="asg-tcard-from" data-testid={`${testId}-from`}>
            <b>As-is</b>
            <span className="asg-ellipsis">{from.text}</span>
            {from.more > 0 && <span className="flex-none">+{from.more}</span>}
          </p>
        )}
        {isFoldable && !isForcedOpen && (
          <button type="button" className="asg-tcard-fold" aria-expanded={!isFolded} data-testid={`${testId}-fold`} onClick={() => setIsUnfolded((prev) => !prev)}>
            {isFolded ? <ChevronRight size={13} strokeWidth={1.75} aria-hidden /> : <ChevronDown size={13} strokeWidth={1.75} aria-hidden />}
            <span className="asg-ellipsis">{foldLabel}</span>
            {isFolded && hasEmptyField && <span className="asg-tcard-fold-todo" role="img" aria-label={t("assign.card.notWritten")} data-testid={`${testId}-fold-todo`} />}
          </button>
        )}
        {!isFolded && (
          <div className="asg-tfs">
            {card.state !== null && (
              <TextBlock
                card={group.id}
                field="change_summary"
                label={t("assign.card.summary")}
                emptyText={t("assign.card.notWritten")}
                isMissing={card.no_change_summary}
                badge={
                  summary?.source === "ai" ? (
                    <Tooltip label={t("assign.card.aiBy", { by: summary.by, at: summary.at === null ? "" : formatKst(summary.at) })}>
                      <span className="asg-tf-ai" tabIndex={0} data-testid={`${testId}-summary-ai`}>
                        <Sparkles size={11} strokeWidth={1.75} aria-hidden />
                        AI
                      </span>
                    </Tooltip>
                  ) : undefined
                }
                note={
                  summary?.stale === true ? (
                    <div className="asg-tf-stale" role="status" data-testid={`${testId}-stale`}>
                      <TriangleAlert size={13} strokeWidth={1.75} aria-hidden />
                      <span>{t("assign.card.stale")}</span>
                      {canWrite && (
                        <button type="button" className="btn asg-mini" data-testid={`${testId}-keep`} onClick={() => actions.onKeep(group.id)}>
                          <Check size={13} strokeWidth={1.75} aria-hidden />
                          {t("assign.card.keep")}
                        </button>
                      )}
                    </div>
                  ) : undefined
                }
                canWrite={canWrite}
                hasKeys={hasKeys}
                panel={actions.panel}
                onPick={() => actions.onPick(group.id, "change_summary")}
                onEdit={() => actions.onEdit(group.id, "change_summary")}
                onCompare={onCompare("change_summary")}
                testId={`${testId}-summary`}
                compareTestId={`${testId}-compare`}
              >
                {renderText("change_summary")}
              </TextBlock>
            )}
            <TextBlock
              card={group.id}
              field="justification"
              label={t("assign.extra.title")}
              emptyText={t("assign.card.notWritten")}
              isMissing={card.no_justification}
              canWrite={canWrite}
              hasKeys={hasKeys}
              panel={actions.panel}
              onPick={() => actions.onPick(group.id, "justification")}
              onEdit={() => actions.onEdit(group.id, "justification")}
              onCompare={onCompare("justification")}
              testId={`${testId}-justification`}
            >
              {renderText("justification")}
            </TextBlock>
          </div>
        )}
      </div>
    </li>
  );
}
