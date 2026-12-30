// 보낸 곳 카드가 여는 것들 - Pick list 플라이아웃 둘(Change summary · Justification, 한 번에 하나)과 글쓰기 창(비교 · 두 칸), 카드 글쇠(C · I · E와 Shift).
// 카드는 한 행에 모이는 To-be 전부다(groupRowCards) - 고른 글은 그 카드들에 함께 쓴다. 무엇을 열지와 고른 글을 어떤 명령으로 보낼지만 여기서 정한다: 카드 글은 edit_row
// (되돌리기 한 번), 다음에 실을 사유("next")는 적어 둘 뿐이다. 글쇠는 마지막으로 만진 카드, 없으면 맨 위 카드의 것이다. 고름이 바뀌어 카드가 사라지면 플라이아웃은 닫힌다.
"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";

import { EditTextsDialog, type EditStart } from "@/components/assign/edit-texts-dialog";
import { PickFlyout } from "@/components/assign/pick-flyout";
import type { CardActions } from "@/components/assign/sent-card";
import { showToast } from "@/components/ui/toast";
import { getPickLists, type BundleJustification, type ParagraphState, type PickField, type RowCard, type TextLang } from "@/lib/api-assign";
import { formatAssignKey, type AssignKeyId } from "@/lib/assign-keys";
import { getToBeOnly } from "@/lib/api-tobe-only";
import type { AiTextPlace, OpenResult } from "@/lib/ai-text-watch";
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
  type RowEdit,
  type RowTextChange,
} from "@/lib/row-card-model";
import type { PlaceLabel } from "@/lib/place-label";
import { useAiTextOpener } from "@/lib/use-ai-text-watch";
import { useLoaded } from "@/lib/use-loaded";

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
  /** 카드의 섹션 번호나 그림 속 문단을 눌렀다 - 그 Tree만 그리로 */
  onShow: CardActions["onShow"];
  /** AI가 다른 내용이라고 본 매핑의 To-be를 다시 고르러 - 그 As-is 문단을 고른 채로 둔다 */
  onRepick: (paragraphId: number) => void;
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

  function chooseLang(next: TextLang) {
    setLangChoice(next);
    saveTextLang(bundleId, next);
  }

  /** 있던 글을 갈아 끼웠으면 되돌릴 길을 알린다 */
  function noteReplaced(group: CardGroup, edits: readonly RowEdit[]) {
    const together = input.together ?? [];
    const isReplaced = edits.some(({ cardIds, change }) => {
      const own = group.cards.filter((card) => cardIds.includes(card.id)); // 빈 곳에만 썼으면 갈아 끼운 글이 없다
      const written = together.includes(group.id) ? cards.filter((card) => together.includes(card.id)) : own;
      return (change.change_summary !== undefined && own.some((card) => card.change_summary !== null)) || (change.justification_extra !== undefined && written.some((card) => card.justification !== ""));
    });
    if (isReplaced) showToast(t("assign.card.replaced", { key: formatAssignKey("undo") }), "info");
  }

  function run(commands: readonly AssignCommand[]) {
    for (const command of commands) input.onCommand(command);
  }

  /** 한 행의 카드 모두에(New 탭에서 함께 고른 것이면 사유는 고른 카드 모두에) 같은 글을 쓰는 명령 */
  function buildCommands(group: CardGroup, change: RowTextChange): AssignCommand[] {
    return group.cards.length > 1 ? buildRowEditCommands([{ cardIds: listWriteIds(group.cards), change }]) : buildCardEditCommands(group.id, input.together ?? [], change);
  }

  function edit(ref: CardRef, field: PickField, drafts: EditStart["drafts"] = {}, asksAi = false) {
    const group = ref === "next" ? null : (groups.find((item) => item.id === ref) ?? null);
    if (ref !== "next" && group === null) return;
    input.onOpen();
    setPanel(null);
    setEditing({ group, path: input.describePath(group?.cards ?? []), start: { field, drafts, asksAi } });
  }

  /** 청해 둔 AI 글의 알림에서 연다 - 지금 고른 것과 상관없이 그 카드의 지금 글로 */
  async function openAsked(place: AiTextPlace): Promise<OpenResult> {
    if (place.bundleId !== bundleId || !canWrite) return "none";
    const pool = place.isAdded ? (await getToBeOnly(bundleId)).added.map((item) => item.card) : [...states.values()].flatMap((state) => state.cards);
    const asked = pool.find((card) => card.id === place.cardId);
    const [group] = asked === undefined ? [] : groupRowCards(pool.filter((card) => card.row_id === asked.row_id));
    if (group === undefined) return "none";
    input.onOpen();
    setPanel(null);
    setEditing({ group, path: { ...input.describePath(group.cards), from: place.from }, start: { field: "change_summary", drafts: {}, asksAi: true, asksCard: place.cardId } });
    return "opened";
  }
  useAiTextOpener(openAsked, { takesLater: true });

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
      noteReplaced(panelGroup, [{ cardIds: panelGroup.cards.map((card) => card.id), change }]);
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
    // Deleted는 Change summary 칸이 없다. 바뀌지 않은 행에서 AI에 청하면 창이 먼저 묻는다
    if (isSummary && activeGroup.merged.state === null) {
      input.onStuck(t("assign.card.deletedNoSummary"));
      return;
    }
    const field: PickField = isSummary ? "change_summary" : "justification";
    if (id === "edit_summary" || id === "edit_justification") edit(activeGroup.id, field);
    else if (id === "ai_summary") edit(activeGroup.id, "change_summary", {}, true);
    else togglePanel(activeGroup.id, field);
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
    onEdit: (ref, field) => edit(ref, field),
    onCompare: (ref, field) => edit(ref, field),
    onKeep: (cardId) => {
      const stale = groups.find((group) => group.id === cardId)?.cards.filter((card) => card.change_summary?.stale === true) ?? [];
      if (stale.length > 0) input.onCommand(buildRowEditCommand(stale[0].id, { keep_change_summary: true }, stale.slice(1).map((card) => card.id)));
    },
    onRemove: (mappingIds) => input.onCommand(buildRemoveCommand(mappingIds)),
    onShow: input.onShow,
  };

  const editedAsis = editing?.group == null ? undefined : [...states.values()].find((state) => state.cards.some((card) => card.id === editing.group?.id))?.id;
  const nodes = (
    <>
      {panel !== null && (
        <PickFlyout
          key={getFlyAnchor(panel.card, panel.kind)}
          anchor={getFlyAnchor(panel.card, panel.kind)}
          field={panel.kind}
          sources={sources}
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
          lang={lang}
          onLang={chooseLang}
          onSave={(edits, draft) => {
            const { group } = editing;
            if (group !== null && edits.length > 0) {
              const commands = group.cards.length > 1 ? buildRowEditCommands(edits) : edits.flatMap(({ change }) => buildCommands(group, change));
              run(commands);
              noteReplaced(group, edits);
              savedDialog.current = { commands, editing: { ...editing, start: { field: editing.start.field, drafts: {}, saved: draft } } };
            }
            setEditing(null);
          }}
          onSaveNext={(text, base) => {
            input.onNextText(text, base);
            setEditing(null);
          }}
          onRepick={editedAsis === undefined ? null : () => input.onRepick(editedAsis)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
  return { actions, isPanelOpen: panel !== null, runKey, restoreRefused, nodes };
}
