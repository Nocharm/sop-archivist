// 보낸 곳 카드가 여는 것들 - Pick list 플라이아웃 둘(Change summary · Justification, 한 번에 하나)과 글쓰기 창(비교 · 두 칸), 카드 글쇠(C · I · E와 Shift).
// 카드는 한 행에 모이는 To-be 전부다(groupRowCards) - 고른 글은 그 카드들에 함께 쓴다. 무엇을 열지와 고른 글을 어떤 명령으로 보낼지만 여기서 정한다: 카드 글은 edit_row
// (되돌리기 한 번), 다음에 실을 사유("next")는 적어 둘 뿐이다. 글쇠는 마지막으로 만진 카드, 없으면 맨 위 카드의 것이다. 고름이 바뀌어 카드가 사라지면 플라이아웃은 닫힌다.
"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";

import { EditTextsDialog, type EditStart } from "@/components/assign/edit-texts-dialog";
import { PickFlyout, type PickAi } from "@/components/assign/pick-flyout";
import type { CardActions } from "@/components/assign/sent-card";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { getPickLists, type BundleJustification, type ParagraphState, type PickField, type RowCard, type TextLang } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { formatAssignKey, type AssignKeyId } from "@/lib/assign-keys";
import type { AssignCommand } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import {
  buildCardEditCommands,
  buildPickChange,
  buildRemoveCommand,
  buildRowEditCommand,
  buildRowEditCommands,
  getFlyAnchor,
  groupRowCards,
  hasAsisLines,
  listBundleSummaries,
  listWriteIds,
  pickActiveGroup,
  readTextLang,
  readPickedBase,
  saveTextLang,
  type CardGroup,
  type CardPanel,
  type CardRef,
  type PickItem,
  type RowTextChange,
} from "@/lib/row-card-model";
import type { PlaceLabel } from "@/lib/place-label";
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
  /** 창 머리 - 카드들이 어디에서 어디로 갔나(places는 cards와 같은 차례) */
  describePath: (cards: readonly RowCard[]) => CardPath;
  onCommand: (command: AssignCommand) => void;
  /** 플라이아웃이나 창을 연다 - 보낸 뒤 다음 문단으로 넘어가기를 버린다(연 카드가 사라지거나 누른 번호가 다음 문단의 추천으로 가지 않게) */
  onOpen: () => void;
  /** 글쇠를 눌렀는데 할 수 없다 - 까닭 알림(설명서에 묻는 단추가 달린다) */
  onStuck: (text: string) => void;
}

export interface CardPath {
  from: string;
  places: PlaceLabel[];
}

interface Editing {
  group: CardGroup | null;
  /** 연 때의 것 - 쓰는 동안 고름이 옮겨 가도 이 카드의 것이다 */
  path: CardPath;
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
  const savedDialog = useRef<{ commands: readonly AssignCommand[]; editing: Editing } | null>(null);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);
  const lists = useLoaded((signal) => getPickLists(signal));
  const summaries = useMemo(() => listBundleSummaries(states.values()), [states]);

  const groups = useMemo(() => groupRowCards(cards), [cards]);
  const panelGroup = openPanel === null || openPanel.card === "next" ? null : (groups.find((group) => group.id === openPanel.card) ?? null);
  // 고름이 바뀌어 카드가 없어졌다 - 렌더 중 상태 맞추기(다시 골라도 저절로 열리지 않게)
  const isGone = openPanel !== null && openPanel.card !== "next" && panelGroup === null;
  if (isGone) setPanel(null);
  const panel = isGone ? null : openPanel;
  const activeGroup = pickActiveGroup(groups, touchedId);
  const lang = langChoice ?? readTextLang(bundleId, input.outputLang);
  const sources = { lists: lists.data, justifications: input.justifications, summaries };

  // AI 제안은 바뀐 카드의 글 칸을 열었을 때만 읽는다 - 새로 더한 카드는 늘 바뀐 카드라 같은 길이다(서버가 새 글로 묻는다)
  const aiCard = (editing !== null ? editing.group : panel !== null ? panelGroup : null)?.merged ?? null;
  const summaryAi = useSummaryAi(bundleId, canWrite && aiCard?.state === "changed" ? aiCard.id : null, revision);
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

  /** 있던 글을 갈아 끼웠으면 되돌릴 길을 알린다 */
  function noteReplaced(group: CardGroup, changes: readonly RowTextChange[]) {
    const together = input.together ?? [];
    const written = together.includes(group.id) ? cards.filter((card) => together.includes(card.id)) : group.cards;
    const isReplaced = changes.some(
      (change) => (change.change_summary !== undefined && group.merged.change_summary !== null) || (change.justification_extra !== undefined && written.some((card) => card.justification !== "")),
    );
    if (isReplaced) showToast(t("assign.card.replaced", { key: formatAssignKey("undo") }), "info");
  }

  function run(commands: readonly AssignCommand[]) {
    for (const command of commands) input.onCommand(command);
  }

  /** 한 행의 카드 모두에(New 탭에서 함께 고른 것이면 사유는 고른 카드 모두에) 같은 글을 쓰는 명령 */
  function buildCommands(group: CardGroup, change: RowTextChange): AssignCommand[] {
    return group.cards.length > 1 ? buildRowEditCommands([{ cardIds: listWriteIds(group.cards), change }]) : buildCardEditCommands(group.id, input.together ?? [], change);
  }

  function edit(ref: CardRef, field: PickField, drafts: EditStart["drafts"] = {}) {
    const group = ref === "next" ? null : (groups.find((item) => item.id === ref) ?? null);
    if (ref !== "next" && group === null) return;
    input.onOpen();
    setPanel(null);
    setEditing({ group, path: input.describePath(group?.cards ?? []), start: { field, drafts } });
  }

  function pickItem(ref: CardRef, field: PickField, item: PickItem) {
    setPanel(null);
    if (item.isBlank) {
      edit(ref, field, { [field]: { text: item.text, picked: item } });
      return;
    }
    if (ref === "next") input.onNextText(item.text, readPickedBase(item));
    else if (panelGroup !== null) {
      const change = buildPickChange(field, item);
      run(buildCommands(panelGroup, change));
      noteReplaced(panelGroup, [change]);
    }
  }

  function togglePanel(card: CardRef, kind: PickField) {
    input.onOpen();
    setPanel(panel !== null && panel.card === card && panel.kind === kind ? null : { card, kind });
  }

  function runKey(id: CardKeyId) {
    if (activeGroup === null) {
      input.onStuck(t("assign.card.needCard"));
      return;
    }
    if (id === "compare") {
      if (!hasAsisLines(activeGroup.merged)) input.onStuck(t("assign.card.noAsis"));
      else if (activeGroup.merged.state === null) input.onStuck(t("assign.card.noCompare"));
      else edit(activeGroup.id, "change_summary");
      return;
    }
    if (!canWrite) return;
    const isSummary = id === "ai_summary" || id === "pick_summary" || id === "edit_summary";
    // Deleted는 Change summary 칸이 없고, 글이 같은 행은 직접 쓰거나 고르기만 한다(물을 것이 없다)
    if (isSummary && (activeGroup.merged.state === null || (id === "ai_summary" && activeGroup.merged.state !== "changed"))) {
      input.onStuck(t(activeGroup.merged.state === null ? "assign.card.deletedNoSummary" : "assign.card.sameNoSummary"));
      return;
    }
    const field: PickField = isSummary ? "change_summary" : "justification";
    if (id === "edit_summary" || id === "edit_justification") edit(activeGroup.id, field);
    else if (id === "ai_summary") {
      input.onOpen();
      setPanel({ card: activeGroup.id, kind: "change_summary" });
      startAi(activeGroup.merged.id, false);
    } else togglePanel(activeGroup.id, field);
  }

  function restoreRefused(command: AssignCommand) {
    const saved = savedDialog.current;
    if (saved === null || !saved.commands.includes(command) || editing !== null) return;
    setPanel(null);
    setEditing(saved.editing);
  }

  const actions: CardActions = {
    panel,
    activeCardId: activeGroup?.id ?? null,
    onTouch: setTouched,
    onPick: togglePanel,
    onEdit: edit,
    onCompare: edit,
    onKeep: (cardId) => {
      const stale = groups.find((group) => group.id === cardId)?.cards.filter((card) => card.change_summary?.stale === true) ?? [];
      if (stale.length > 0) input.onCommand(buildRowEditCommand(stale[0].id, { keep_change_summary: true }, stale.slice(1).map((card) => card.id)));
    },
    onRemove: (mappingIds) => input.onCommand(buildRemoveCommand(mappingIds)),
  };

  const nodes = (
    <>
      {panel !== null && (
        <PickFlyout
          key={getFlyAnchor(panel.card, panel.kind)}
          anchor={getFlyAnchor(panel.card, panel.kind)}
          field={panel.kind}
          sources={sources}
          ai={ai}
          lang={lang}
          onLang={chooseLang}
          onPick={(item) => pickItem(panel.card, panel.kind, item)}
          onClose={() => setPanel(null)}
        />
      )}
      {editing !== null && (
        <EditTextsDialog
          bundleId={bundleId}
          revision={revision}
          cards={editing.group?.cards ?? []}
          together={editing.group !== null && (input.together ?? []).includes(editing.group.id) ? cards.filter((card) => input.together?.includes(card.id)) : []}
          from={editing.path.from}
          places={editing.path.places}
          canWrite={canWrite}
          nextText={input.nextText}
          start={editing.start}
          sources={sources}
          ai={ai}
          lang={lang}
          onLang={chooseLang}
          onSave={(edits, draft) => {
            const { group } = editing;
            if (group !== null && edits.length > 0) {
              const commands = group.cards.length > 1 ? buildRowEditCommands(edits) : edits.flatMap(({ change }) => buildCommands(group, change));
              run(commands);
              noteReplaced(group, edits.map((item) => item.change));
              savedDialog.current = { commands, editing: { ...editing, start: { field: editing.start.field, drafts: {}, saved: draft } } };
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
