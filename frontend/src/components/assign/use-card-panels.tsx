// 보낸 곳 카드가 여는 것들 - 플라이아웃 셋(Compare · Change summary · Justification의 Pick list, 한 번에 하나)과 글 고치기 창, 카드 글쇠(C · I · E와 Shift).
// 무엇을 열지와 고른 글을 어떤 명령으로 보낼지만 여기서 정한다: 카드 글은 edit_row 하나(되돌리기 한 번), 다음에 실을 사유("next")는 적어 둘 뿐이다.
// 글쇠는 마지막으로 만진 카드, 없으면 맨 위 카드의 것이다. 고름이 바뀌어 카드가 사라지면 플라이아웃은 닫힌다.
"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";

import { CompareFlyout } from "@/components/assign/compare-view";
import { EditTextsDialog, type EditStart } from "@/components/assign/edit-texts-dialog";
import { PickFlyout, type PickAi } from "@/components/assign/pick-flyout";
import type { CardActions } from "@/components/assign/sent-card";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { getPickLists, type BundleJustification, type ParagraphState, type PickField, type RowCard, type RowEditOp, type TextLang } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { formatAssignKey, type AssignKeyId } from "@/lib/assign-keys";
import type { AssignCommand } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import {
  buildCardEditCommands,
  buildPickChange,
  buildRemoveCommand,
  buildRowEditCommand,
  getFlyAnchor,
  hasAsisLines,
  listBundleSummaries,
  pickActiveCard,
  readTextLang,
  saveTextLang,
  type CardPanel,
  type CardPanelKind,
  type CardRef,
  type PickItem,
  readPickedBase,
} from "@/lib/row-card-model";
import { useLoaded } from "@/lib/use-loaded";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { useSummaryAi } from "@/lib/use-summary-ai";

export const CARD_KEYS = ["compare", "ai_summary", "pick_summary", "pick_justification", "edit_summary", "edit_justification"] as const satisfies readonly AssignKeyId[];
export type CardKeyId = (typeof CARD_KEYS)[number];

export function isCardKey(id: AssignKeyId): id is CardKeyId {
  return (CARD_KEYS as readonly AssignKeyId[]).includes(id);
}

interface CardPanelsInput {
  bundleId: number;
  revision: number;
  outputLang: TextLang;
  /** 고른 줄이 든 카드 */
  cards: readonly RowCard[];
  /** 함께 고른 카드(New 탭의 정한 것) - 사유는 이 카드 모두에 들어간다 */
  together?: readonly number[];
  states: ReadonlyMap<number, ParagraphState>;
  justifications: readonly BundleJustification[];
  canWrite: boolean;
  /** 다음에 보낼 것에 실을 사유 */
  nextText: string;
  /** base = 그 글이 나온 이 묶음의 글(고르지 않고 썼으면 null) */
  onNextText: (text: string, base: string | null) => void;
  /** 창 제목 옆 한 줄 - 카드가 어디에서 어디로 갔나 */
  describePath: (card: RowCard | null) => string;
  onCommand: (command: AssignCommand) => void;
  /** 플라이아웃이나 창을 연다 - 보낸 뒤 다음 문단으로 넘어가기를 버린다(연 카드가 사라지거나 누른 번호가 다음 문단의 추천으로 가지 않게) */
  onOpen: () => void;
  /** 글쇠를 눌렀는데 할 수 없다 - 까닭 알림(설명서에 묻는 단추가 달린다) */
  onStuck: (text: string) => void;
}

interface Editing {
  card: RowCard | null;
  /** 연 때의 한 줄 - 쓰는 동안 고름이 옮겨 가도 이 카드의 것이다 */
  path: string;
  start: EditStart;
}

export interface CardPanels {
  actions: CardActions;
  /** 플라이아웃이 열려 있다 - 보내는 글쇠를 쉬게 한다 */
  isPanelOpen: boolean;
  runKey: (id: CardKeyId) => void;
  /** 서버가 거절한 저장이 창에서 쓴 글이면 그 글 그대로 창을 다시 연다 - 쓴 글을 잃지 않게 */
  restoreRefused: (command: AssignCommand) => void;
  /** 플라이아웃 · 창 - 판의 끝에 그린다 */
  nodes: ReactNode;
}

export function useCardPanels(input: CardPanelsInput): CardPanels {
  const { bundleId, revision, cards, states, canWrite } = input;
  const { t } = useI18n();
  const [openPanel, setPanel] = useState<CardPanel | null>(null);
  const [touchedId, setTouched] = useState<number | null>(null);
  // 창은 연 때의 카드를 붙든다 - 쓰는 동안 다른 사람의 저장이 와도 쓰던 글을 잃지 않는다(카드가 사라졌으면 저장 때 서버가 알린다)
  const [editing, setEditing] = useState<Editing | null>(null);
  // 창의 Save가 줄에 세운 마지막 명령과 그때의 글
  const savedDialog = useRef<{ command: AssignCommand; editing: Editing } | null>(null);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);
  const lists = useLoaded((signal) => getPickLists(signal));
  const summaries = useMemo(() => listBundleSummaries(states.values()), [states]);

  const panelCard = openPanel === null || openPanel.card === "next" ? null : (cards.find((card) => card.id === openPanel.card) ?? null);
  // 고름이 바뀌어 카드가 없어졌다 - 렌더 중 상태 맞추기(다시 골라도 저절로 열리지 않게)
  const isGone = openPanel !== null && openPanel.card !== "next" && panelCard === null;
  if (isGone) setPanel(null);
  const panel = isGone ? null : openPanel;
  const activeCard = pickActiveCard(cards, touchedId);
  const lang = langChoice ?? readTextLang(bundleId, input.outputLang);
  const sources = { lists: lists.data, justifications: input.justifications, summaries };

  // AI 제안은 바뀐 카드의 글 칸을 열었을 때만 읽는다 - 새로 더한 카드는 늘 바뀐 카드라 같은 길이다(서버가 새 글로 묻는다)
  const aiCard = editing !== null ? editing.card : panel !== null && panel.kind !== "compare" ? panelCard : null;
  const summaryAi = useSummaryAi(bundleId, aiCard?.state === "changed" ? aiCard.id : null, revision);
  const summaryModel = useAiModelChoice("change_summary");

  function startAi(cardId: number, force: boolean) {
    summaryAi.start(cardId, force, summaryModel.requestModel).catch((error: unknown) => {
      if (error instanceof ApiError && error.rule?.code === "ai_model_unavailable") summaryModel.forget(); // 고른 모델이 그사이 꺼졌다 - 칩은 지정 모델로
      showToast(humanizeApiError(error, t), "error");
    });
  }
  const ai: PickAi | null = aiCard?.state !== "changed" ? null : { state: summaryAi.state, isStarting: summaryAi.isStarting, onStart: (force) => startAi(aiCard.id, force), model: summaryModel };

  function chooseLang(next: TextLang) {
    setLangChoice(next);
    saveTextLang(bundleId, next);
  }

  /** 카드에 쓴다 - 있던 글을 갈아 끼웠으면 되돌릴 길을 알린다 */
  function commit(card: RowCard, change: Omit<RowEditOp, "op" | "mapping_id">): AssignCommand {
    const together = input.together ?? [];
    const commands = buildCardEditCommands(card.id, together, change);
    for (const command of commands) input.onCommand(command);
    const isShared = together.includes(card.id);
    const isReplaced =
      (change.change_summary !== undefined && card.change_summary !== null) ||
      (change.justification_extra !== undefined && cards.some((item) => (item.id === card.id || (isShared && together.includes(item.id))) && item.justification !== ""));
    if (isReplaced) showToast(t("assign.card.replaced", { key: formatAssignKey("undo") }), "info");
    return commands[0];
  }

  function edit(ref: CardRef, field: PickField, drafts: EditStart["drafts"] = {}) {
    const card = ref === "next" ? null : (cards.find((item) => item.id === ref) ?? null);
    if (ref !== "next" && card === null) return;
    input.onOpen();
    setPanel(null);
    setEditing({ card, path: input.describePath(card), start: { field, drafts } });
  }

  function pickItem(ref: CardRef, field: PickField, item: PickItem) {
    setPanel(null);
    if (item.isBlank) {
      edit(ref, field, { [field]: { text: item.text, picked: item } });
      return;
    }
    if (ref === "next") input.onNextText(item.text, readPickedBase(item));
    else if (panelCard !== null) commit(panelCard, buildPickChange(field, item));
  }

  function togglePanel(card: CardRef, kind: CardPanelKind) {
    input.onOpen();
    setPanel(panel !== null && panel.card === card && panel.kind === kind ? null : { card, kind });
  }

  function runKey(id: CardKeyId) {
    if (activeCard === null) {
      input.onStuck(t("assign.card.needCard"));
      return;
    }
    if (id === "compare") {
      if (!hasAsisLines(activeCard)) input.onStuck(t("assign.card.noAsis"));
      else if (activeCard.state === null) input.onStuck(t("assign.card.noCompare"));
      else togglePanel(activeCard.id, "compare");
      return;
    }
    if (!canWrite) return;
    const isSummary = id === "ai_summary" || id === "pick_summary" || id === "edit_summary";
    // Deleted는 Change summary 칸이 없고, 글이 같은 행은 직접 쓰거나 고르기만 한다(물을 것이 없다)
    if (isSummary && (activeCard.state === null || (id === "ai_summary" && activeCard.state !== "changed"))) {
      input.onStuck(t(activeCard.state === null ? "assign.card.deletedNoSummary" : "assign.card.sameNoSummary"));
      return;
    }
    const field: PickField = isSummary ? "change_summary" : "justification";
    if (id === "edit_summary" || id === "edit_justification") edit(activeCard.id, field);
    else if (id === "ai_summary") {
      input.onOpen();
      setPanel({ card: activeCard.id, kind: "change_summary" });
      startAi(activeCard.id, false);
    } else togglePanel(activeCard.id, field);
  }

  function restoreRefused(command: AssignCommand) {
    const saved = savedDialog.current;
    if (saved === null || saved.command !== command || editing !== null) return;
    setPanel(null);
    setEditing(saved.editing);
  }

  const actions: CardActions = {
    panel,
    activeCardId: activeCard?.id ?? null,
    onTouch: setTouched,
    onPanel: togglePanel,
    onEdit: edit,
    onKeep: (cardId) => input.onCommand(buildRowEditCommand(cardId, { keep_change_summary: true })),
    onRemove: (mappingIds) => input.onCommand(buildRemoveCommand(mappingIds)),
  };

  const nodes = (
    <>
      {panel !== null && panel.kind === "compare" && panelCard !== null && (
        <CompareFlyout
          key={getFlyAnchor(panel.card, "compare")}
          bundleId={bundleId}
          card={panelCard}
          revision={revision}
          canWrite={canWrite}
          onEnter={() => {
            setPanel(null);
            commit(panelCard, { change_summary: { source: "compare" } });
          }}
          onOverride={(override) => {
            setPanel(null);
            input.onCommand(buildRowEditCommand(panelCard.id, { unchanged_override: override }));
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel !== null && panel.kind !== "compare" && (
        <PickFlyout
          key={getFlyAnchor(panel.card, panel.kind)}
          anchor={getFlyAnchor(panel.card, panel.kind)}
          field={panel.kind}
          sources={sources}
          ai={ai}
          lang={lang}
          onLang={chooseLang}
          onPick={(item) => pickItem(panel.card, panel.kind as PickField, item)}
          onClose={() => setPanel(null)}
        />
      )}
      {editing !== null && (
        <EditTextsDialog
          bundleId={bundleId}
          revision={revision}
          card={editing.card}
          together={editing.card !== null && (input.together ?? []).includes(editing.card.id) ? cards.filter((card) => input.together?.includes(card.id)) : []}
          path={editing.path}
          nextText={input.nextText}
          start={editing.start}
          sources={sources}
          ai={ai}
          lang={lang}
          onLang={chooseLang}
          onSave={(change, drafts) => {
            if (editing.card !== null && change !== null) {
              savedDialog.current = { command: commit(editing.card, change), editing: { ...editing, start: { field: editing.start.field, drafts } } };
            }
            setEditing(null);
          }}
          onSaveNext={(text, base) => {
            input.onNextText(text, base);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
  return { actions, isPanelOpen: panel !== null, runKey, restoreRefused, nodes };
}
