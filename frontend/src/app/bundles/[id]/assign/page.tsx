// 3단계 Assign - Old 조각을 한 줄씩(한/영 짝은 함께) 보낼 곳을 정한다. 보낼 곳은 이미 쓴 New 문서의 문장(옛 짝 맞추기)이거나
// 아직 안 쓴 To-Be 문서의 칸(옛 분류), 또는 삭제·외부 이동이다. 가운데는 Old 원문(Split 조각이 곧 목록) ‖ New 원문,
// 오른쪽은 고른 곳·확정·우선순위 아코디언이다(설계 2026-11-09-assign-unified, docs/architecture/decisions.md).
// 보기는 둘이다 - 양 단(Old ‖ New)과 한 단(Old 문서 하나만 넓게, 설계 2026-11-15-assign-merge-documents-design.md §3.1). 한 단에서는 New 칸·세로선·연결선을 그리지 않는다.
// 상태 · 데이터 · 동작은 use-assign-page.tsx의 useAssignPage()에 있고, 이 파일은 그리기만 한다(쪼개기 1단계).
"use client";

import { CircleSlash, FileCheck2, FileUp, FolderOutput, Inbox, Link2, ListChecks, ListTree, MousePointerClick, Sparkles, SquarePlus, Trash2, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { ChildrenPanel } from "@/components/assign/children-panel";
import { FindBand } from "@/components/assign/find-band";
import { IdenticalPanel } from "@/components/assign/identical-panel";
import { AssignContextMenu } from "@/components/assign/assign-context-menu";
import { AssignHelp } from "@/components/assign/assign-help";
import { LinkLines } from "@/components/assign/link-lines";
import { JoinMenu } from "@/components/assign/join-menu";
import { getSpotAttrs, PlaceGap, type PlaceSpotView, type SpotAttrs } from "@/components/assign/place-spot";
import { LinkBadge, type LinkDocsOptions } from "@/components/assign/link-badge";
import { NewBundle } from "@/components/assign/new-bundle";
import { NewPaper } from "@/components/assign/new-paper";
import { NewPane, NewPaneEmpty, type NewPlaceSpots } from "@/components/assign/new-pane";
import { DocDashboard } from "@/components/assign/doc-dashboard";
import { OldPane } from "@/components/assign/old-pane";
import { PairColumn, PairViewToggle } from "@/components/assign/pair-column";
import { PairBracket } from "@/components/assign/pair-bracket";
import { PairFollowModal } from "@/components/assign/pair-follow-modal";
import { PairSuggestAll, PairSuggestChip } from "@/components/assign/pair-suggest";
import { PairLines } from "@/components/assign/pair-lines";
import { PaneDivider } from "@/components/assign/pane-divider";
import { RecentRemarks, REMARK_MAX_LENGTH, RemarkModal } from "@/components/assign/remark-modal";
import { SideFloat } from "@/components/assign/side-float";
import { SpacePreview } from "@/components/assign/space-preview";
import { ResetModal } from "@/components/assign/reset-modal";
import { Modal } from "@/components/modal";
import { TemplateView, type TemplateSpot } from "@/components/template/template-view";
import { CutPop } from "@/components/paper/cut-pop";
import type { ComposedStyleChoice } from "@/components/paper/number-cell";
import type { PaperNumberCell } from "@/components/paper/paper";
import type { DocShape } from "@/lib/doc-shape-model";
import { FilterChip } from "@/components/status";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { LeftoverTranslations } from "@/components/assign/leftover-translations";
import { AcceptSuggestionsModal } from "@/components/assign/accept-suggestions-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { BundleLoadError } from "@/components/bundle-load-error";
import { flashElement, Truncate } from "@/components/ui/motion";
import { formatGapLabel, PLACE_REFUSAL_KEYS, readGapKey, type Placement, type PlaceSpot } from "@/lib/place-spot-model";
import { listAckWarnings } from "@/lib/missing-warnings-model";
import { type ChangeType, type DocumentView, type EditOp } from "@/lib/api-sop";
import { formatAssignKey, formatMainKey } from "@/lib/assign-keymap";
import { isBundleCaptionNeeded } from "@/lib/caption-model";
import { countJoinedLines } from "@/lib/join-sentence-model";
import type { CEdit } from "@/lib/c-edit-model";
import { getDestinationId, previewSlotChange, readSlotKind } from "@/lib/classify-model";
import { buildComposedRows, buildComposedStrips } from "@/lib/composed-model";
import { useI18n } from "@/lib/i18n";
import { useComposedOrder } from "@/lib/use-composed-order";
import { navigate } from "@/lib/nav-buffer";
import { mapNewChecks, pickBandBox } from "@/lib/multi-pick-model";
import { buildNewAiFilter, listNewAiLinks, readNewAiPill } from "@/lib/new-ai-filter-model";
import { buildNewOverlay } from "@/lib/new-overlay-model";
import { buildSheetDraft, formatSpaceReloadKey, isSpaceEnabled, pickSpaceSheet } from "@/lib/space-preview-model";
import { buildDeletedFolds } from "@/lib/deleted-fold-model";
import type { IndentChange } from "@/lib/indent-model";
import { hasTocLineIn, listPartSheets } from "@/lib/paper-model";
import { isPairHintShown, listPairMates, type BracketTold } from "@/lib/pair-bracket-model";
import { readManyButton } from "@/lib/pick-bar-model";
import { getNewDocumentsHref, getStageHref } from "@/lib/stages";
import { toggleTocOpen } from "@/lib/toc-block-model";
import { type SelectOption } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { AssignSidePanel } from "./assign-side-panel";

import { AssignBar } from "./assign-bar";
import { QueueFailure } from "./queue-failure";
import { useAssignPage, NO_NUMBERS, findDestinationDoc, revealElement } from "./use-assign-page";

const NO_SECTIONS: ReadonlySet<string> = new Set();

// New 용지의 삭제된 줄 블록은 고르지 않는다 - 블록 고름(결정 칸 · U · R 글쇠)은 Old 문서만이다
const ignoreNoisePick = () => undefined;

export default function AssignPage() {
  const state = useAssignPage();
  // 엮은 문서 순서 저장 응답의 라벨 언어 - 엮은 문서를 받는 언어와 같게(화면 언어)
  const { lang: uiLang } = useI18n();
  const {
    t, bundleId, bundle, canEdit, docs, oldDocs, docViews, unitsKey, reloadSeq, tobe, tobeData, writtenList,
    readMarkStatus, readAiPlace, suggestedTargetUnits, unitMap, written, writtenMap, rows, rowMap, rowOfUnit, labelOptions, ready, showSkeleton, unsourced,
    mode, foldOpen, setFoldOpen, foldMatch, clearRowPick, activeKey, row, pickedId, pickScope, spaceUnitIds, spaceOriginalIds, spaceOriginalNumbers, spaceNewOriginal, spacePickSeq, newUnitId, panel, soloDocId, setSoloDocId, isSolo, isNewEdit, tocOpen, setTocOpen,
    tocPick, checked, newRemarks, setNewRemarks, joinMenu, setJoinMenu, ctxMenu, setCtxMenu, focusNew,
    setDrafts, draft, destination, rowUnits, reasonNow, unsavedCount, leaveTo, setLeaveTo,
    aiDest, isAiRow, recommendations, linkIds, candidateIds, setManualOldDoc, oldView, acceptKind, setAcceptKind, acceptDoc, paperModel,
    canPairView, isPairView, pairColumns, pairLinks, partKeys, oldDocId, leftShape, soloUnit, soloUnits, cutUnit, cutLine, linkedTargets,
    registerNumberHandle, setManualPart, changePart, activePart, isInPart, isFoldEmpty, foldElsewhere, writtenDocs, composedDocs, toggleKey, liveDoc, isNewDocOpen,
    newDocId, newAiReturn, setNewAiReturn, isComposedDoc, newFileId, newLoad, newView, newModel, newTabs, composedDoc, newRows, headingNotes, sectionMarks, joinableIds,
    templateTitles, linkPairs, view, changeView, zoomPane, setPanes, remarkEdit, setRemarkEdit, focusAfterRef, busy, isAnyPending, isGlobalPending, paperPending, pendingDeletes, expectedNumbers, editConfirm,
    oldPaneRef, bulk, setBulk,
    resetScope, setResetScope, slots, newDraft, draftSlotKey, placeResolved, canPlaceClick, pickedSpotKey,
    setCarvePick, carve, carveText, clearCarve, togglePairViewByButton, pairFrom, setPairFrom, mergeArm, keyRange, pairSource, isLeftPairPick, isRightPairPick, captionPickBundle, setCaptionPick, selectToc, openNewCtxMenu,
    openSolo, goToUnit, ctxSections, ctxSide, readCtxReach, bundleRefPending, isLinkedToWritten, captionPendingKeys, docDashboard, openCtxMenu, runUnitEdit,
    rewrapTable, unwrapTable, unwrapAi, newUnwrapAi, tableFollow, leftTools, rightTools, rightShape, describeEditConfirm, pairGrip, clearNoise, openNoiseReason, hiddenLabels, unhideDocSection, hideAsk, tableAsk, splitAtCut, handleOldDoubleClick, handleNewDoubleClick, carveShape,
    runCtx, revertHeadings, planJoinIn, joinIn, renderOldActions, acceptAll,
    pressNewBox, renderPickBar, showNewDoc, jump, handleJoinPick, readJoinAfter, pickJoinMenu, handleFramePress, pickPlaceSpot, pickOwnAiLine, jumpToNew, openNewDoc,
    showInNew, jumpToOld, pickTemplateLine, fillTemplateMissing, isOldDrag, finishPairPick, handleOldClick, markRecHover, revealPick,
    setRevealPick, progress, renderPlaceLabel, listDestinationEls, error, pairFollowAsk, pairSuggestions, acceptPairSuggestions, pickBar, pressLinkMany, manyNumbers, lastOldPress,
  } = state;



  // AI 거르기에서 띠를 눌러 펼친 칸(이미 쓴 New 문서) - key가 지금 것일 때만 산다
  const [aiOpen, setAiOpen] = useState<{ key: string; sections: ReadonlySet<string> }>({ key: "", sections: NO_SECTIONS });
  // 떨어진 짝 괄호선(11-23 명세 E1) - 괄호선 층이 알린 것(그때 고른 박스 · 보임). 안내 줄은 지금 고름을 잰 뒤에는 괄호선이 보여도 늘 서고(lib/pair-bracket-model isPairHintShown),
  // 그 전은 자리만 비워 둬 고를 때 아래 내용이 밀렸다 올라오지 않는다
  const [bracketFor, setBracketFor] = useState<{ old: BracketTold | null; new: BracketTold | null }>({ old: null, new: null });
  const oldSelectedId = (isNewEdit ? null : cutUnit?.id) ?? (isSolo ? soloUnit?.id : pickedId) ?? null;
  const newSelectedId = (isNewEdit ? cutUnit?.id : null) ?? newUnitId;
  const oldMateIds = useMemo(() => (paperModel ? listPairMates(paperModel.units, oldSelectedId) : []), [paperModel, oldSelectedId]);
  // 짝 제안(F2-R4) - Unit → 그 Unit이 든 제안(두 박스 모두에 칩)
  const pairSuggestionOf = new Map(pairSuggestions.flatMap((item) => item.unitIds.map((unitId) => [unitId, item] as const)));
  const newMateIds = useMemo(() => (newModel ? listPairMates(newModel.units, newSelectedId) : []), [newModel, newSelectedId]);
  function showBracket(side: "old" | "new", unitId: number | null, shown: boolean) {
    setBracketFor((prev) => (prev[side]?.unitId === unitId && prev[side]?.shown === shown ? prev : { ...prev, [side]: { unitId, shown } }));
  }
  // New 문장에 포인터를 올리면 그 문장을 가리키는 추천 카드를 밝힌다. 카드에서 붙인 표시는 카드가 뗀다(그 사이 여기서 지우지 않게)
  const newHoverMarked = useRef(false);
  const markNewHover = useEffectEvent((target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest<HTMLElement>('[data-pane="new"] :is(.new-line[data-target], .new-block, .new-slot-empty)') : null;
    if (!el) {
      if (newHoverMarked.current) markRecHover([]);
      newHoverMarked.current = false;
      return;
    }
    newHoverMarked.current = true;
    const cards = recommendations.flatMap((rec, index) => {
      const els = listDestinationEls(rec.destination);
      return els.includes(el) ? [...els, document.querySelector<HTMLElement>(`[data-testid="assign-rec-${index}"]`)] : [];
    });
    markRecHover(cards.filter((item): item is HTMLElement => item !== null && item !== el));
  });
  useEffect(() => {
    const onOver = (event: PointerEvent) => markNewHover(event.target);
    document.addEventListener("pointerover", onOver);
    return () => document.removeEventListener("pointerover", onOver);
  }, []);
  if (revealPick !== null && revealPick.rowKey !== activeKey) setRevealPick(null);
  const showPicked = useEffectEvent(() => {
    const el = revealPick ? listDestinationEls(revealPick.destination)[0] : undefined;
    if (!el) return;
    revealElement(el);
    flashElement(el);
    setRevealPick(null);
  });
  useEffect(() => {
    if (!revealPick) return;
    const frame = requestAnimationFrame(() => showPicked());
    return () => cancelAnimationFrame(frame);
  }, [revealPick, newDocId, composedDoc, written, newModel]);

  // 엮은 문서의 작은 메뉴를 New 칸의 문단을 눌러 열었으면 떠 있지 않고 그 문단 상자 안에 단추 줄로 펼친다 - 눈이 누른 문단에 머문다(사용자 결정 2026-11-19)
  const readInlineTarget = (anchor: HTMLElement): number | null => (anchor.matches('[data-pane="new"] .new-line') ? Number(anchor.dataset.target) : null);
  const joinLineId = joinMenu && composedDoc ? readInlineTarget(joinMenu.anchor) : null;
  function renderJoinMenu(inline: boolean): ReactNode {
    if (!joinMenu || !composedDoc) return null;
    const sources = composedDoc.sections.flatMap((section) => section.items).find((item) => item.target_id === joinMenu.targetId)?.source_unit_ids ?? [];
    return (
      <JoinMenu
        key={joinMenu.seq}
        anchor={joinMenu.anchor}
        offset={joinMenu.offset}
        lineCount={countJoinedLines(sources, joinMenu.rowKey, (unitId) => rowOfUnit.get(unitId))}
        canPlaceAfter={readJoinAfter(joinMenu.targetId).kind === "gap"}
        onPick={pickJoinMenu}
        onClose={() => setJoinMenu(null)}
        inline={inline}
      />
    );
  }
  const reloadAll = () => {
    for (const source of [docs, tobe, writtenList]) if (source.error !== null) source.reload();
    if (docViews.error !== null) docViews.retry();
  };
  // 삭제로 확정한 줄과 방금 삭제를 누른 줄은 흐린 한 줄로 접는다(설계 D6) - 펼침은 용지가 고름으로 정한다(고른 동안만, 떠나면 다시 접힘)
  const deletedFolds = useMemo(() => buildDeletedFolds(rows, unitMap, { filter: state.filter, pendingDeletes }), [rows, unitMap, state.filter, pendingDeletes]);
  // 빈 템플릿(엮은 문서) 기본 보기의 순서 · 칸 옮기기 · 번호 표시(시안 2 D6) - Order 화면과 같은 저장 길, 화면 문서에 먼저 얹고 두 보기가 같은 문서를 그린다
  const composedOrder = useComposedOrder({ bundleId, doc: isComposedDoc ? composedDoc : null, labelLang: uiLang });
  const shownComposed = composedOrder.doc;
  const composedStrips = useMemo(() => (shownComposed ? buildComposedStrips(shownComposed) : null), [shownComposed]);
  // New 여럿 고름(Shift · Ctrl/⌘ · ⇧G)은 Old 여럿 고름과 같은 덩어리 테 · 꼬리표 - 짝은 한 줄(두 박스 모두), 고른 New 문서의 용지(양 단 New 칸 · 한 단 왼쪽 용지)에
  const { checkedNew } = state;
  const newCheckModel = isSolo ? paperModel : newModel;
  const newChecks = useMemo(
    () => (newCheckModel === null || checkedNew.size === 0 ? undefined : mapNewChecks([...checkedNew], newCheckModel.units)),
    [newCheckModel, checkedNew],
  );
  if (!ready) {
    return error !== null ? (
      <BundleLoadError error={error} onRetry={reloadAll} testId="assign" />
    ) : (
      <div className="p-4" data-testid="assign-loading">
        {showSkeleton && <span className="sk h-[480px] w-full" />}
      </div>
    );
  }

  // 출처 없는 New 문장 거르기 - New 문서에 거는 거르기라 New 칸 머리에 둔다(1.2.0 피드백, 한 단·Pair view에서는 New 칸이 없어 보이지 않는다). Old 거르기 칩을 누르면 풀린다
  const unsourcedChip =
    written.length > 0 ? (
      <span role="tablist" aria-label={t("assign.filterUnsourced")} className="flex new-unsourced">
        <FilterChip
          tone="danger"
          label={t("assign.filterUnsourced")}
          count={unsourced.length}
          selected={mode === "unsourced"}
          onClick={state.enterUnsourced}
          testId="assign-filter-unsourced"
          icon={TriangleAlert}
          shrinks
        />
      </span>
    ) : null;
  // 고른 줄의 AI 제안만 New 칸에 남기는 거르기 - New 칸 머리의 칩으로 켜고 브라우저에 기억한다(규칙은 lib/new-ai-filter-model). 출처 없는 New 모드는 고른 Old 줄이 없는 것으로 본다
  const newAiUnitIds = mode === "old" ? (row?.unitIds ?? null) : null;
  const newAiFilter = buildNewAiFilter(view.newAiOnly, newAiUnitIds, newRows, suggestedTargetUnits);
  // 그 줄의 확정 전 AI 제안이 다른 New 문서에 있으면 New 칸은 그대로 두고 칸 머리 아래 알약으로 연다 - 연 뒤에는 보던 문서로 돌아가기
  const newAiDest = newAiUnitIds !== null && isAiRow ? aiDest : null;
  const newAiDocId = findDestinationDoc(newAiDest, writtenMap);
  const newAiPill = readNewAiPill({ isOn: view.newAiOnly, suggestionDocId: isNewDocOpen(newAiDocId) ? newAiDocId : null, openDocId: newDocId, returnDocId: newAiReturn?.key === toggleKey ? newAiReturn.docId : null });
  const newAiLinked = newAiDest?.kind === "link" ? writtenMap.get(newAiDest.targetIds[0]) : undefined;
  const newAiPlace = newAiDest === null ? null : newAiLinked ? { title: newAiLinked.doc_code, text: newAiLinked.section_path } : renderPlaceLabel(newAiDest);
  // 펼친 칸은 고른 줄이나 문서가 바뀌면 다시 접힌다
  const aiOpenKey = `${newDocId ?? ""}:${newAiFilter?.key ?? ""}`;
  const openAiSections = aiOpen.key === aiOpenKey ? aiOpen.sections : NO_SECTIONS;
  const newAiChip = (
    <>
      {/* 칸 머리가 좁으면 이름(.schip-l)이 통째로 숨고 아이콘만 남는다 - 그때만 툴팁(FilterChip shrinks와 같다) */}
      <Tooltip label={t("assign.newAi.only")} whenClipped>
        <button type="button" className="schip schip-btn new-ai-chip" data-tone="ai_suggested" aria-pressed={view.newAiOnly} aria-label={t("assign.newAi.only")} data-testid="assign-new-ai-only" onClick={() => changeView({ newAiOnly: !view.newAiOnly })}>
          <Sparkles size={13} strokeWidth={1.75} className="flex-none" aria-hidden />
          <span className="schip-l" data-clip="">
            {t("assign.newAi.only")}
          </span>
        </button>
      </Tooltip>
      {view.newAiOnly && newAiFilter === null && (
        <span className="pane-sub new-ai-hint" data-testid="assign-new-ai-hint">
          {t("assign.newAi.pick")}
        </span>
      )}
    </>
  );
  const newAiBanner = newAiPill ? (
    <div className="new-ai-row">
      <button
        type="button"
        className="new-ai-pill"
        data-kind={newAiPill.kind}
        data-testid="assign-new-ai-open"
        onClick={() => {
          setNewAiReturn(newAiPill.kind === "open" && newDocId !== null ? { key: toggleKey, docId: newDocId } : null);
          showNewDoc(newAiPill.docId);
        }}
      >
        {newAiPill.kind === "open" ? (
          <>
            <Truncate text={t("assign.newAi.elsewhere", { doc: newAiPlace?.title ?? "", place: newAiPlace?.text ?? "" })} revealOnFocus />
            <span className="flex-none">→ {t("assign.newAi.open")}</span>
          </>
        ) : (
          <Truncate text={t("assign.newAi.back", { doc: writtenDocs.find(([docId]) => docId === newAiPill.docId)?.[1] ?? composedDocs.find((doc) => doc.id === newAiPill.docId)?.code ?? "" })} revealOnFocus />
        )}
      </button>
    </div>
  ) : null;

  const oldDocOptions = oldDocs.map((doc) => ({ value: String(doc.id), label: doc.doc_code || doc.file_name }));
  // 한 단에서는 이미 쓴 New 문서도 같은 칸에서 고른다(그 파일의 문서 id) - 아직 쓰지 않은 New 문서는 엮은 미리 보기라 고칠 원문이 없다
  const writtenFiles = writtenDocs.flatMap(([targetDocId, code]) => {
    const fileId = (tobeData?.docs ?? []).find((doc) => doc.id === targetDocId)?.document_id ?? null;
    return fileId === null ? [] : [{ fileId, code }];
  });
  const paperDocOptions: SelectOption<string>[] = view.single
    ? [
        ...oldDocOptions,
        ...writtenFiles.map((file) => ({
          value: String(file.fileId),
          label: (
            <span>
              {file.code} <span className="text-ink-3">· {t("assign.solo.option")}</span>
            </span>
          ),
          triggerLabel: file.code,
          tip: file.code,
        })),
      ]
    : oldDocOptions;
  const newDocOptions: SelectOption<string>[] = [
    ...writtenDocs.map(([docId, code]) => ({ value: String(docId), label: code })),
    ...composedDocs.map((doc) => ({
      value: String(doc.id),
      label: (
        <span>
          {doc.code} <span className="text-ink-3">· {t("assign.composedOption")}</span>
        </span>
      ),
      triggerLabel: doc.code,
      tip: doc.code,
    })),
  ];
  const highlightIds = new Set(isSolo ? soloUnits.map((unit) => unit.id) : (row?.unitIds ?? []));
  // 템플릿 보기에서 칠할 줄 - 고른 Old 줄에서 온 새 문장(짝이면 두 절반 모두)
  const templateSelected = new Set((composedDoc?.sections ?? []).flatMap((section) => section.items.filter((item) => item.source_unit_ids.some((id) => highlightIds.has(id))).map((item) => item.target_id)));
  const composedRows = composedDoc ? buildComposedRows(shownComposed ?? composedDoc) : [];
  /** 엮은 문서 번호 칸의 C 번호 표시 - 글머리 기호는 깊이도(• 0 · ○ 1 · ▪ 2) */
  function pickComposedStyle(targetId: number, choice: ComposedStyleChoice) {
    const edits: CEdit[] = [...(choice.depth === null ? [] : [{ kind: "indent" as const, targetId, depth: choice.depth }]), { kind: "style", targetId, style: choice.style }];
    composedOrder.apply(edits);
  }
  // 클릭 배치의 자리 보기(MD 2 S3) - 기본 보기와 템플릿 보기가 같은 보기를 쓴다(두 절반의 같은 자리는 같은 보기라 함께 골라진 모양이 된다)
  let newPlace: NewPlaceSpots | null = null;
  const placeBySection = new Map<string, PlaceSpotView>();
  if (canPlaceClick && placeResolved && composedDoc && row) {
    const toView = (key: string, placement: Placement, spot: PlaceSpot, label: string): PlaceSpotView => ({
      key,
      open: placement.kind === "place",
      label: placement.kind === "refused" ? t(PLACE_REFUSAL_KEYS[placement.reason]) : label,
      picked: key === pickedSpotKey,
      onPick: (isMouse) => pickPlaceSpot(spot, key, isMouse),
    });
    const heads = new Map<string, PlaceSpotView>();
    for (const head of placeResolved.heads) {
      if (head.placement.kind === "none") continue;
      // 선언한 부록이 없는 9장은 놓을 수 있되 알린다(사용자 결정 C, 2026-11-18)
      const hint = head.placement.kind === "place" && head.placement.hint === "declare_appendix" ? t("template.drop.declareAppendix") : "";
      const view = toView(`s:${head.sectionKey}`, head.placement, { kind: "section", sectionKey: head.sectionKey }, hint);
      heads.set(head.rowKey, view);
      placeBySection.set(head.sectionKey, view);
    }
    const gaps = new Map<string, PlaceSpotView>();
    for (const gap of placeResolved.gaps) {
      if (gap.placement.kind === "none") continue;
      gaps.set(gap.key, toView(`g:${gap.key}`, gap.placement, gap.spot, gap.placement.kind === "place" ? formatGapLabel(gap.placement, t) : ""));
    }
    // 확정 전 AI 제안 줄 - 고른 줄의 것(mine)은 그 추천을 고르는 길, 다른 줄의 것은 누를 수 없다
    const aiLines = new Map<number, "mine" | "other">();
    for (const section of composedDoc.sections)
      for (const item of section.items) if (item.status === "ai_suggested") aiLines.set(item.target_id, item.source_unit_ids.some((id) => row.unitIds.includes(id)) ? "mine" : "other");
    newPlace = { heads, gaps, aiLines, aiOtherTip: t("assign.place.aiOther"), onPickAi: pickOwnAiLine };
  }
  /** 템플릿 보기의 자리 속성 - 칸 자리는 기본 보기와 같은 보기(WI 장은 그 단계의 instruction 칸), 앱이 만드는 것은 까닭, 다른 줄의 AI 제안 줄은 알림 */
  function readTemplateSpotProps(spot: TemplateSpot): SpotAttrs | undefined {
    if (!newPlace) return undefined;
    if (spot.kind === "line") return newPlace.aiLines.get(spot.targetId) === "other" ? { "data-place-tip": newPlace.aiOtherTip } : undefined;
    if (spot.kind === "fixed") return getSpotAttrs({ key: `f:${spot.what}`, open: false, label: t(PLACE_REFUSAL_KEYS[spot.what]), picked: false, onPick: () => undefined });
    const view = placeBySection.get(spot.sectionKey) ?? placeBySection.get(`${spot.sectionKey}:instruction`);
    return view ? getSpotAttrs(view) : undefined;
  }
  /** 템플릿 보기의 번호 줄 사이 틈 - 두 절반의 같은 자리(같은 의미 묶음 경계)는 기본 보기와 같은 틈 보기 */
  function renderTemplateGap(_sectionKey: string, prevId: number | null, nextId: number | null, lang: string): ReactNode {
    const key = newPlace && placeResolved ? readGapKey(placeResolved.blocks, prevId, nextId) : null;
    const view = key === null ? undefined : newPlace?.gaps.get(key);
    return view ? <PlaceGap view={view} testId={`assign-tpl-place-${lang}-${view.key}`} /> : null;
  }
  // 고른 New 문장 - 이을 문장, 또는 양 단에서 New 문장의 짝을 고르는 중이면 모은 문장
  const pickedNew = new Set(isRightPairPick ? (pairFrom?.picked ?? []).flatMap((unitId) => written.find((item) => item.new_unit_id === unitId)?.target_id ?? []) : [...linkIds, ...(destination?.kind === "join" ? [destination.targetId] : [])]);
  // 이미 쓴 New 문서의 박스 위에 얹을 것 - 렌더마다 다시 짓되 박스마다의 key가 글이라 용지의 먼 덩어리는 제 것이 바뀔 때만 다시 그린다
  // 찾기(F7)로 걸린 줄은 AI 거르기가 접지 않는다(keepTargetIds) - 거르기 상태는 그대로
  const newOverlay = buildNewOverlay({ rows: isComposedDoc ? [] : written.filter((item) => item.target_doc_id === newDocId), candidateIds, pickedIds: pickedNew, focusId: focusNew, aiFilter: newAiFilter, openAiSections, tabOf: newTabs?.tabOf, keepTargetIds: state.findDocHits });
  // New 용지에 보여야 할 박스 - 이동해 갈 곳, 누른 추천의 곳, 출처 없는 New의 고른 문장(각주 · 미주면 꼬리말 탭)
  const readNewUnit = (targetId: number | null | undefined) => (targetId == null ? null : (newOverlay.unitOfTarget.get(targetId) ?? null));
  const showUnitIds = [readNewUnit(jump?.side === "new" ? jump.id : null), readNewUnit(revealPick?.destination.kind === "link" ? revealPick.destination.targetIds[0] : null), readNewUnit(focusNew)];
  const isCellPickable = canEdit;
  const readSourceLabel = (unitId: number) => (unitMap.get(unitId)?.display_id ?? String(unitId)).replace(/^OLD-/, "");
  /** 이미 쓴 New 문서의 박스를 누름 - 그 박스를 고른다(이을 수 없는 박스도 고르고 단추 줄의 잇기가 까닭을 보인다). 칸도 늘 누를 수 있다 */
  function pickNewBox(unitId: number, keys: { shiftKey: boolean; additive: boolean }) {
    pressNewBox(unitId, newOverlay.boxes.get(unitId)?.targetId ?? null, keys.additive, keys.shiftKey);
  }

  // 확인이 남은 누락 의심 경고의 문단 - 용지의 그 줄에 표시한다. 위쪽 줄의 목록에서 확인하면(문서 목록을 다시 받아) 사라진다
  const warnBlockIds = new Set(listAckWarnings(docs.data ?? []).flatMap((item) => (item.docId === oldDocId && item.warning.acked_by === null && item.warning.block_id !== null ? [item.warning.block_id] : [])));
  // Shift로 고른 줄, 그리고 짝 고르기에서 모은 문장
  const pickedOld = new Set([...[...checked].flatMap((key) => rowMap.get(key)?.unitIds ?? []), ...(isLeftPairPick ? (pairFrom?.picked ?? []) : [])]);
  // 용지의 data-pick은 짝 고르기만, Shift로 여럿 고른 줄은 덩어리 표시(Unit → 줄 키) - 일괄 삭제는 위 pickedOld를 그대로 쓴다
  const pairPickedOld = new Set(isLeftPairPick ? (pairFrom?.picked ?? []) : []);
  const checkedOldRows = new Map([...checked].flatMap((key) => (rowMap.get(key)?.unitIds ?? []).map((unitId) => [unitId, key] as const)));
  // 여러 줄 잇기의 차례 번호(F3-R2 · R4) - New를 둘 이상 골랐을 때 Old 줄의 체크 자리와 New 박스에 문서 순서로
  const checkNumbers = manyNumbers !== null && manyNumbers.olds.size > 0 ? new Map([...manyNumbers.olds].flatMap(([key, no]) => (rowMap.get(key)?.unitIds ?? []).map((unitId) => [unitId, no] as const))) : undefined;
  const newLinkNumbers = manyNumbers !== null && manyNumbers.news.size > 0 ? manyNumbers.news : undefined;
  // 짝 고르는 중의 안내 한 줄 - 고르는 문장이 있는 칸의 머리 아래에 둔다(Old 용지, 또는 양 단에서 New 문장을 다듬는 중이면 New 칸)
  const pairBanner = pairSource ? (
    <div className="flex items-center gap-2 border-b border-line bg-accent-tint px-3 py-1.5 text-xs" role="status" data-testid="assign-pair-pick">
      <Link2 size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
      <span className="min-w-0 flex-1 text-ink" data-testid="assign-pair-pick-text">
        {pairFrom && pairFrom.picked.length > 0 ? t("assign.pairPicked", { id: pairSource.display_id, n: pairFrom.picked.length }) : t("assign.pairPick", { id: pairSource.display_id })}
      </span>
      {pairFrom && pairFrom.picked.length > 0 && (
        <button type="button" className="btn pri h-7 flex-none" data-testid="assign-pair-pick-run" disabled={busy} onClick={() => finishPairPick(pairFrom.picked)}>
          {t("assign.pairPickRun", { n: pairFrom.picked.length + 1 })} <kbd>↵</kbd>
        </button>
      )}
      <button type="button" className="btn ghost h-7 flex-none" data-testid="assign-pair-pick-cancel" onClick={() => setPairFrom(null)}>
        {t("common.cancel")} <kbd>Esc</kbd>
      </button>
    </div>
  ) : null;
  // 캡션 줄 고르는 중의 안내 한 줄 - Old 용지 머리 아래(짝 고르기 안내와 같은 자리, 함께 열리지 않는다)
  const captionBanner = captionPickBundle ? (
    <div className="flex items-center gap-2 border-b border-line bg-accent-tint px-3 py-1.5 text-xs" role="status" data-testid="assign-caption-pick">
      <MousePointerClick size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
      <span className="min-w-0 flex-1 text-ink" data-testid="assign-caption-pick-text">{t("assign.captionPick", { id: captionPickBundle.display_id })}</span>
      <button type="button" className="btn ghost h-7 flex-none" data-testid="assign-caption-pick-cancel" onClick={() => setCaptionPick(null)}>
        {t("common.cancel")} <kbd>Esc</kbd>
      </button>
    </div>
  ) : null;
  // 이을 상대를 기다리는 안내 - 기다리는 쪽 칸 머리 아래(Esc · 그 쪽을 누르면 끝)
  const linkWaitBanner = (to: "old" | "new") =>
    state.linkWait === to ? (
      <div className="flex items-center gap-2 border-b border-line bg-accent-tint px-3 py-1.5 text-xs" role="status" data-testid="assign-link-wait">
        <Link2 size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
        <span className="min-w-0 flex-1 text-ink">{t(to === "new" ? "assign.linkWait.new" : "assign.linkWait.old")}</span>
        <button type="button" className="btn ghost h-7 flex-none" data-testid="assign-link-wait-cancel" onClick={() => state.setLinkWait(null)}>
          {t("common.cancel")} <kbd>Esc</kbd>
        </button>
      </div>
    ) : null;
  // ⇧J ⇧J · ⇧K ⇧K로 무장한 합치기의 안내 한 줄 - 다듬는 쪽 칸 머리 아래, 짝 고르기 · 캡션 고르기와 같은 자리(함께 열리지 않는다)
  const mergeBanner = mergeArm ? (
    <div className="flex items-center gap-2 border-b border-line bg-accent-tint px-3 py-1.5 text-xs" role="status" data-testid="assign-merge-armed">
      <Link2 size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
      <span className="min-w-0 flex-1 text-ink">{t(mergeArm.kind === "merge" ? "assign.key.mergeArmedMerge" : "assign.key.mergeArmedPair", { key: formatAssignKey(mergeArm.dir === 1 ? "merge_next" : "merge_prev") })}</span>
    </div>
  ) : null;
  // 칸 머리 아래 띠의 모양 - 고른 박스 아래에 붙을 때(near)는 박스 안 단추 줄 자리의 타일(.near-band, D8 band=box)
  const bandClass = (near: boolean) => (near ? "near-band" : "flex items-center gap-2 border-b border-line bg-accent-tint px-3 py-1.5 text-xs");
  // 박스 안에 붙은 띠를 눌러도 그 박스를 다시 고르거나 끌지 않는다(용지가 클릭을 위임으로 듣는다)
  const bandProps = (near: boolean) => (near ? { "data-no-drag": "", onClick: (event: { stopPropagation: () => void }) => event.stopPropagation() } : {});
  // ⇧G 범위 고르기의 안내 한 줄(F3-R10) - 켠 쪽 칸 머리 아래(왼쪽 용지는 지금 박스 바로 아래). 켜진 동안은 여러 줄 잇기 띠보다 앞이다(끝나면 그 띠가 보인다)
  const keyRangeBanner = (side: "old" | "new", near = false) =>
    keyRange?.side === side ? (
      <div className={bandClass(near)} role="status" data-testid="assign-key-range" {...bandProps(near)}>
        <ListChecks size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
        <span className="min-w-0 flex-1 text-ink">{t("assign.key.rangeOn", { move: `${formatMainKey("move_next")}/${formatMainKey("move_prev")}`, key: formatMainKey("multi_pick") })}</span>
      </div>
    ) : null;
  // 여러 줄 잇기의 미리보기 띠(F3-R4) - Old 줄을 여럿 고른 채 New를 골랐을 때 마지막에 고른 Old 박스 바로 아래(D8 band=box). 어디로 이어질지(또는 막는 까닭)와 건너뛴 줄 수, Enter와 같은 잇기 단추
  const many = pickBar.many;
  const multiLinkBanner = (near: boolean) => many ? (
    <div className={bandClass(near)} role="status" data-testid="assign-multi-link" data-plan={many.plan.kind} {...bandProps(near)}>
      <Link2 size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
      <span className="min-w-0 flex-1 text-ink" data-testid="assign-multi-link-text">
        {t(many.note.key, many.note.vars)}
        {many.reason !== null && many.reason.key !== many.note.key && <span className="text-warn"> · {t(many.reason.key, many.reason.vars)}</span>}
        {many.skipped > 0 && many.note.key !== "assign.multi.allSkipped" && <span className="text-ink-3" data-testid="assign-multi-link-skipped"> · {t("assign.multi.skipped", { n: many.skipped })}</span>}
        {state.newSkipped > 0 && <span className="text-ink-3" data-testid="assign-multi-link-skipped-new"> · {t("assign.multi.skippedNew", { n: state.newSkipped })}</span>}
      </span>
      <button type="button" className="btn pri h-7 flex-none" data-testid="assign-multi-link-run" aria-disabled={many.isEnter ? undefined : "true"} disabled={busy} onClick={pressLinkMany}>
        {t(readManyButton(many).key, readManyButton(many).vars)} <kbd>↵</kbd>
      </button>
    </div>
  ) : null;
  // 하위 따라 잇기의 묻는 띠(F18-R1, D8) - 번호 줄을 이은 직후, 양쪽에 아직 잇지 않은 바로 아래 줄이 있을 때. [미리 보기]는 오른쪽 칸 자리에 판을 연다
  const childBand = state.childBand;
  const childBanner = (near: boolean) => childBand ? (
    <div className={bandClass(near)} role="status" data-testid="assign-children-band" data-old={childBand.oldCount} data-new={childBand.newCount} {...bandProps(near)}>
      <ListTree size={14} strokeWidth={1.5} className="flex-none text-ink-2" aria-hidden />
      <span className="min-w-0 flex-1 text-ink" data-testid="assign-children-band-text">{t("assign.children.ask", { old: childBand.oldCount, new: childBand.newCount })}</span>
      <button type="button" className="btn pri h-7 flex-none" data-testid="assign-children-preview" onClick={state.openChildren}>
        {t("assign.children.preview")}
      </button>
      <Tooltip label={t("assign.children.dismiss")} align="end">
        <button type="button" className="btn ghost icon h-6 w-6 flex-none" aria-label={t("assign.children.dismiss")} data-testid="assign-children-dismiss" onClick={state.closeChildren}>
          <X size={13} strokeWidth={1.6} aria-hidden />
        </button>
      </Tooltip>
    </div>
  ) : null;
  // 왼쪽 칸의 띠 - 기다림 · 짝 · 캡션 · 합치기 안내는 칸 머리 아래, ⇧G 범위 · 여러 줄 잇기 띠는 여럿 고름에 마지막으로 든 박스(누른 박스 · ⇧G로 간 박스, 한 단 New는 지금 박스)
  // 바로 아래 그 박스의 단추 줄 자리(D8 band=box) - 박스와 함께 스크롤한다. 그 박스를 왼쪽 용지가 그리지 않으면(Pair view · 다른 부분 탭 · 거르기로 빈 용지 · 다른 문서)
  // 지금까지처럼 칸 머리 아래라 띠가 사라지지 않는다
  const headBanner = linkWaitBanner("old") ?? (isRightPairPick ? null : (pairBanner ?? captionBanner ?? (isNewEdit ? null : mergeBanner)));
  const leftBand = (near: boolean) => (headBanner !== null || isRightPairPick ? null : (keyRangeBanner(isSolo ? "new" : "old", near) ?? multiLinkBanner(near)));
  // 마지막에 누른 박스를 Ctrl로 뺐으면 지금 고른 박스, 그것도 고름 밖이면 남은 고름의 문서 차례 마지막 박스 아래(lib/multi-pick-model pickBandBox)
  const bandBoxId = isSolo ? oldSelectedId : checked.size === 0 ? null : pickBandBox(lastOldPress, oldSelectedId, checkedOldRows, paperModel?.order ?? []);
  const bandUnitId = bandBoxId !== null && !isPairView && !isFoldEmpty && paperModel?.units.has(bandBoxId) === true && isInPart(bandBoxId) ? bandBoxId : null;
  const nearBand = bandUnitId === null ? null : leftBand(true);
  // 묻는 띠의 자리 - 이은 New 박스 바로 아래(오른쪽 용지가 그 박스를 그릴 때), 아니면(한 단 · 다른 New 문서 · 표 칸) 이은 Old 박스 아래, 그 박스도 왼쪽 용지에 없으면 칸 머리 아래.
  // 여러 줄 잇기 · ⇧G 띠가 왼쪽에 떠 있으면 그 띠가 먼저다(지금 하는 일) - 묻는 띠는 그동안 New 박스 아래에만 남는다
  const childNewUnitId = childBand !== null && childBand.newUnitId !== null && !isSolo && mode === "old" && !isComposedDoc && newModel?.units.has(childBand.newUnitId) === true ? childBand.newUnitId : null;
  const isLeftBandFree = headBanner === null && !isRightPairPick && leftBand(false) === null;
  const childOldUnitId = childBand !== null && childNewUnitId === null && isLeftBandFree && !isPairView && !isFoldEmpty && paperModel?.units.has(childBand.unitId) === true && isInPart(childBand.unitId) ? childBand.unitId : null;
  const oldBanner = headBanner ?? (bandUnitId === null ? leftBand(false) : null) ?? (childNewUnitId === null && childOldUnitId === null && isLeftBandFree ? childBanner(false) : null);
  // 같은 문장 찾기 띠(F7) - New 칸 위, 다른 안내 띠보다 먼저(함께 열려도 찾기는 사람이 연 것이라 남는다)
  const { find, findResult } = state;
  const findBand = find !== null ? (
    <FindBand
      query={find.query}
      at={find.at}
      total={findResult?.hits.length ?? 0}
      inDoc={findResult?.docs.find((doc) => doc.docId === newDocId)?.targetIds.length ?? 0}
      inputRef={state.findInputRef}
      onQuery={state.changeFindQuery}
      onStep={state.stepFind}
      onClose={state.closeFind}
    />
  ) : null;
  const withFindBand = (banner: ReactNode): ReactNode => (findBand === null ? banner : <>{findBand}{banner}</>);
  // 고른 Old 박스의 이은 New 문서 목록(F2) - 문서 차례는 New 칸 문서 고르개와 같고, 고르면 배지와 같은 길로 New 칸이 그 문서 그 문장으로 간다
  const linkDocs: LinkDocsOptions = { order: writtenDocs.map(([docId]) => docId), onPick: showInNew };

  /** 번호 칸 - 원문 글자는 그대로 두고 번호 범위만 바꾸는 쪼개기 편집이라 줄의 배정은 그대로다. 고치는 문서는 그 용지의 문서(Old · New) */
  function buildNumberCell(paperShape: DocShape | null): PaperNumberCell {
    return {
      // 그 줄이 처리 중이면 용지가 그 번호 칸만 끈다
      busy: isGlobalPending,
      expected: expectedNumbers,
      handleRef: registerNumberHandle,
      onSave: (unitId, number, follow, indentShift) =>
        runUnitEdit(paperShape, { type: "set_number", unit_id: unitId, number, follow, ...(indentShift === undefined ? {} : { indent_shift: indentShift }) }, number === null ? t("assign.number.didClear") : t("assign.number.didSet", { n: number }), unitId),
      // 들여쓰기는 두 번 저장한다(B8 7-a) - 누른 줄, 이어져 함께 바뀐 줄. Ctrl+Z 한 번이 함께 바뀐 줄만 되돌린다(같은 문서 쓰기는 차례로 간다)
      onIndent: (plan, delta, label) => {
        const toItem = (change: IndentChange) => ({ unit_id: change.unitId, indent_shift: change.indentShift });
        const unitId = plan.clicked.unitId;
        runUnitEdit(paperShape, { type: "set_indents", units: [toItem(plan.clicked)] }, t(delta < 0 ? "assign.number.didOutdent" : "assign.number.didIndent", { id: label }), unitId);
        if (plan.batch.length > 0) {
          const done = t(delta < 0 ? "assign.number.didOutdentMore" : "assign.number.didIndentMore", { id: label, n: plan.batch.length });
          runUnitEdit(paperShape, { type: "set_indents", units: plan.batch.map(toItem) }, done, unitId);
        }
      },
    };
  }
  /** 글자를 끌어 고름 - 저절로 삭제된 줄의 글자는 떼어 내지 않는다(서버 toc_line_locked), 먼저 삭제 취소 */
  function pickCarve(paperView: DocumentView, range: { blockId: number; start: number; end: number }) {
    if (!hasTocLineIn(paperView.units, range.blockId)) setCarvePick({ docId: paperView.document.id, ...range });
  }
  // 글자 골라 새 박스의 띠 - 글자를 고른 문서의 용지 위에 선다(왼쪽 용지 · 양 단의 New)
  const carveBanner = carve && (
    <div className="flex items-center gap-2 border-b border-line bg-accent-tint px-3 py-1.5 text-xs" role="status" data-testid="assign-carve">
      <span className="flex-none font-semibold text-ink">{t("split.carve")}</span>
      <Truncate className="min-w-0 flex-1 text-ink-2" text={carveText} testId="assign-carve-text" />
      <button
        type="button"
        className="btn h-7 flex-none"
        data-testid="assign-carve-run"
        disabled={busy}
        onClick={() => {
          const op: EditOp = { type: "carve", block_id: carve.blockId, start: carve.start, end: carve.end };
          clearCarve();
          runUnitEdit(carveShape, op, t("split.didCarve"), null);
        }}
      >
        <SquarePlus size={14} strokeWidth={1.5} aria-hidden />
        {t("split.carveRun")}
      </button>
      <button type="button" className="btn ghost icon h-7 w-7 flex-none" aria-label={t("common.cancel")} data-testid="assign-carve-cancel" onClick={clearCarve}>
        <X size={14} strokeWidth={1.5} aria-hidden />
      </button>
    </div>
  );
  const placeOf = (unitIds: number[]) => {
    const decided = unitIds.map((id) => unitMap.get(id)).find((unit) => unit?.status === "confirmed");
    if (!decided) {
      // 아직 정하지 않은 줄의 AI 추천 - 확정 줄과 같은 자리, 보라 점선으로 갈린다
      const aiPlace = readAiPlace(unitIds);
      // 제외(제목) - 사람이 정하지 않은 1수준 제목. 진행 수에서 빠진 줄임을 삭제 · 간 곳과 같은 자리에 알린다(F8-R3). AI 추천이 있으면 그것이 먼저다
      if (aiPlace === null && unitIds.length > 0 && unitIds.every((id) => unitMap.get(id)?.title_excluded)) {
        return (
          <span className="strip-note is-excluded" data-tip={t("assign.titleExcludedTip")} data-testid={`assign-excluded-note-${unitIds[0]}`}>
            <CircleSlash size={11} strokeWidth={1.75} aria-hidden />
            <span className="strip-note-text">{t("assign.titleExcluded")}</span>
          </span>
        );
      }
      return aiPlace === null ? null : (
        <span className="strip-note is-ai" data-testid={`assign-ai-note-${unitIds[0]}`}>
          <Sparkles size={11} strokeWidth={1.75} aria-hidden />
          <span className="strip-note-text">{t("assign.aiNote", { place: aiPlace })}</span>
        </span>
      );
    }
    // 글 앞 아이콘이 간 곳의 종류를 말한다 - 글이 함께 있어 아이콘은 장식이다
    if (decided.decision.disposition === "delete") {
      return (
        <span className="strip-note is-delete">
          <Trash2 size={11} strokeWidth={1.75} aria-hidden />
          <span className="strip-note-text">{t("classify.deleted")}</span>
        </span>
      );
    }
    if (decided.decision.disposition === "move_external") {
      return (
        <span className="strip-note">
          <FolderOutput size={11} strokeWidth={1.75} aria-hidden />
          <span className="strip-note-text">{decided.decision.move_target_code}</span>
        </span>
      );
    }
    const linked = written.filter((item) => item.source_unit_ids.some((id) => unitIds.includes(id)));
    if (linked.length > 0) {
      // 지금 열린 New 문서의 문장이 있으면 그리로 - 없으면 첫 문장의 문서를 연다
      const goal = linked.find((item) => item.target_doc_id === newDocId) ?? linked[0];
      const sourceId = goal.source_unit_ids.find((id) => unitIds.includes(id)) ?? unitIds[0];
      return (
        <button type="button" className="strip-note" aria-label={`${t("assign.jumpNew")}: ${linked[0].doc_code}`} data-testid={`assign-note-${unitIds[0]}`} onClick={() => jumpToNew(sourceId, goal.target_id)}>
          <FileCheck2 size={11} strokeWidth={1.75} aria-hidden />
          <span className="strip-note-text">
            {linked[0].doc_code} {linked.map((item) => item.section_path || item.order_index).join(" + ")}
          </span>
        </button>
      );
    }
    return (
      <span className="strip-note">
        <Inbox size={11} strokeWidth={1.75} aria-hidden />
        <span className="strip-note-text">{t("classify.assigned")}</span>
      </span>
    );
  };

  // Space 미리보기에 덮어 그릴 확정 전 고른 곳 - 새 SOP 칸 · WI 자리를 골랐고 아직 저장하지 않았을 때만(값은 서버에 보내지 않는다)
  const pendingPlace = draft.destination?.kind === "slot" || draft.destination?.kind === "slot_heading" || draft.destination?.kind === "step" ? draft.destination : null;
  const pendingDoc = pendingPlace ? (tobeData?.docs ?? []).find((doc) => doc.id === pendingPlace.docId) : undefined;
  const pendingOption = pendingPlace ? labelOptions.find((option) => option.id === getDestinationId(pendingPlace)) : undefined;
  // 문장마다의 변경 종류 - 결정 칸의 표시와 같은 규칙(구조 종류가 먼저, 아니면 글 비교 "=" / "수정")
  const readPendingChange = (slot: (typeof slots)[number]): ChangeType => readSlotKind(slot, slots) ?? previewSlotChange(slot, draft.texts[slot.key]);
  const spaceDraft =
    pendingDoc && pendingOption
      ? buildSheetDraft({
          docCode: pendingDoc.code,
          docTitle: pendingDoc.title,
          place: pendingOption.label,
          changes: pendingPlace?.kind === "slot_heading" ? ["heading"] : slots.length === 0 ? ["as_is"] : slots.map(readPendingChange),
        })
      : undefined;



  return (
    <>
      <div className="assign-frame relative grid h-full min-h-0" data-testid="assign" onClick={handleFramePress}>
        {/* 절대 위치라 격자 칸을 차지하지 않는다 - 작업 화면 바닥에서 올라온다 */}
        <SpacePreview
          bundleId={bundleId}
          sheet={pickSpaceSheet(view.single)}
          enabled={isSpaceEnabled(pickSpaceSheet(view.single), { hasDoc: oldView !== null, unitCount: oldView?.units.length ?? 0, rowCount: rows.length })}
          docId={oldDocId}
          docCode={oldView?.document.doc_code || oldView?.document.file_name || ""}
          reloadKey={formatSpaceReloadKey(unitsKey, reloadSeq, oldView?.document.revision ?? null)}
          unitIds={spaceUnitIds}
          pickSeq={spacePickSeq}
          picked={row && rowUnits.length > 0 ? { id: rowUnits[0].display_id, text: rowUnits.map((unit) => unit.text).join(" ") } : null}
          draft={spaceDraft}
          originalUnitIds={spaceOriginalIds}
          originalNumbers={spaceOriginalNumbers}
          newOriginal={spaceNewOriginal}
          split={view.split}
        />
        <div className="assign-desk">
          <AssignBar state={state} />
          {state.queueFailure !== null && <QueueFailure text={state.queueFailure} onRetry={state.retryCommand} onDiscard={state.discardCommands} />}
          {rows.length === 0 ? (
            <EmptyState
              icon={Inbox}
              testId="assign-empty"
              title={t("classify.emptyTitle")}
              body={t("classify.noUnits")}
              action={
                <Link href={getStageHref(bundleId, "documents")} className="btn" data-testid="assign-empty-documents">
                  <FileUp size={16} strokeWidth={1.5} aria-hidden />
                  {t("assign.openDocuments")}
                </Link>
              }
            />
          ) : (
            <div ref={setPanes} className="assign-panes" onClick={state.handleBlankClick} data-single={view.single && !isPairView ? "" : undefined} data-pair-view={isPairView ? "" : undefined} style={{ "--split": `${view.split * 100}%` }}>
              {pairColumns ? (
              // Pair view - Old 칸·New 칸·이음 선 자리에 KO 칸 | 세로선 | EN 칸 | 짝 선. 세로선(폭)과 확대(왼쪽 Old 값, 오른쪽 New 값)는 그대로 쓴다
              <>
              <PairColumn
                side="ko"
                items={pairColumns.ko}
                docLabel={oldDocOptions.find((option) => option.value === String(oldView?.document.id))?.label}
                toggle={<PairViewToggle on onToggle={togglePairViewByButton} />}
                banner={oldBanner !== null ? oldBanner : null}
                selectedIds={highlightIds}
                pickedIds={pickedOld}
                statusOf={readMarkStatus}
                canDrag={isOldDrag}
                onUnitClick={handleOldClick}
                zoom={view.zoomOld}
                onZoom={(dir) => zoomPane("old", dir)}
              />
              <PaneDivider value={view.split} onCommit={(ratio) => changeView({ split: ratio })} onCollapse={() => changeView({ single: true })} />
              <PairColumn
                side="en"
                items={pairColumns.en}
                selectedIds={highlightIds}
                pickedIds={pickedOld}
                statusOf={readMarkStatus}
                canDrag={isOldDrag}
                onUnitClick={handleOldClick}
                zoom={view.zoomNew}
                onZoom={(dir) => zoomPane("new", dir)}
              />
              <PairLines links={pairLinks} focusIds={highlightIds} />
              </>
              ) : (
              <>
              <OldPane
                docOptions={paperDocOptions}
                docId={String(oldView?.document.id ?? soloDocId ?? "")}
                docTitle={oldView?.document.title ?? ""}
                docTag={isSolo ? t("assign.writtenTag") : "Old"}
                docDash={
                  oldView ? (
                    <DocDashboard
                      bundleId={bundleId}
                      docId={oldView.document.id}
                      docLabel={oldView.document.doc_code || oldView.document.file_name}
                      docTitle={oldView.document.title}
                      stats={docDashboard}
                      bundleLine={{ ...progress, refs: bundleRefPending, captions: captionPendingKeys.length }}
                      onOpenDoc={openNewDoc}
                      isDocOpen={isNewDocOpen}
                    />
                  ) : undefined
                }
                onDocChange={(value) => {
                  if (writtenFiles.some((file) => file.fileId === Number(value))) {
                    openSolo(Number(value));
                    return;
                  }
                  setSoloDocId(null);
                  setManualOldDoc(Number(value));
                  clearRowPick();
                }}
                model={paperModel}
                fold={foldMatch && leftTools.fold ? { matchIds: foldMatch, open: foldOpen, onOpenChange: setFoldOpen } : undefined}
                foldEmpty={
                  isFoldEmpty
                    ? foldElsewhere.map((place) => ({ ...place, label: `${oldDocOptions.find((option) => option.value === String(place.docId))?.label ?? place.docId} · ${t(`split.tab.${place.part}`)} · ${place.count}` }))
                    : null
                }
                onFoldGo={(docId, part) => {
                  setManualOldDoc(docId);
                  clearRowPick();
                  setManualPart({ key: "", part });
                }}
                placeholder={<span className="sk h-[480px] w-full" />}
                selectedId={oldSelectedId}
                highlightIds={highlightIds}
                scope={pickScope}
                held={panel.side === "new" && !isSolo}
                // 떨어진 짝 안내 줄 - 누르면 짝의 원래 자리로 가 그 박스를 고른다(설계 D3)
                pairHint={mode === "old" ? { onGo: goToUnit, isHidden: !isPairHintShown(bracketFor.old, oldSelectedId) } : undefined}
                single={view.single}
                // 짝 카드 안 순서 손잡이 - 고른 박스가 짝 전부가 이어 붙은 카드 안이면(설계 D8)
                pairGrip={pairGrip}
                // 삭제로 확정한 줄의 접힌 한 줄 - 한 단으로 연 New 문서에는 줄이 없다
                deleted={leftTools.deleted ? { folds: deletedFolds } : undefined}
                pickedIds={pairPickedOld}
                // 한 단으로 연 New는 New 여럿 고름(Old 줄이 없다)
                checkedRows={isSolo ? newChecks : checkedOldRows}
                checkNumbers={isSolo ? undefined : checkNumbers}
                warnBlockIds={warnBlockIds}
                statusOf={readMarkStatus}
                renderNote={placeOf}
                // 삭제·이동한 묶음, 이미 쓴 New 문서(혼자 연 문서)의 묶음과 그 문서에 이은 묶음(입구 2 - 캡션을 그 문서가 정한다)은 캡션이 필요 없다
                isCaptionNeeded={(unitId, hasCaption) => isBundleCaptionNeeded(unitMap.get(unitId), hasCaption, isLinkedToWritten(unitId))}
                // 저절로 삭제된 줄(목차 · 본문 앞부분 · 개정 이력)은 흐린 블록으로 접는다(MD 1 F6 · 쪼개기 먼저 §7 R3 · §8 4-3). 한 단으로 연 New도 같은
                // 블록 · 사유 쓰기 · 삭제 취소이고, 블록 고름(결정 칸 · U · R 글쇠)은 Old 문서만이다
                noise={
                  !leftTools.noise
                    ? undefined
                    : {
                        canEdit,
                        // 처리 중인 블록만 꺼진다(용지가 잠긴 Unit으로 본다) - 묶음 전체 일 동안은 모두
                        busy: isGlobalPending,
                        onClear: (unitIds) => {
                          if (oldView) clearNoise(oldView.document.id, unitIds);
                        },
                        onReason: (unitIds) => {
                          if (oldView) openNoiseReason(oldView.document.id, unitIds);
                        },
                        open: tocOpen,
                        selected: !isSolo && tocPick !== null && tocPick.docId === oldView?.document.id ? tocPick : null,
                        onToggle: (key) => setTocOpen((open) => toggleTocOpen(open, key)),
                        onPick: (key, unitId) => {
                          if (oldView && !isSolo) selectToc(oldView.document.id, key, unitId, false);
                        },
                        // 한 단으로 연 New 문서 - 블록은 DELETED가 아니라 HIDDEN이고, 손으로 숨긴 구역도 같은 블록이다(F9 D4). Old 문서는 DELETED 그대로
                        tone: isSolo ? "hidden" : undefined,
                        hidden: isSolo && oldView ? { labels: hiddenLabels, onUnhide: (sectionId) => unhideDocSection(oldView.document.id, sectionId) } : undefined,
                      }
                }
                // 제목에서 바꾼 조항 묶음 머리(F8b) - Old와 한 단으로 연 New 모두
                headingShift={leftTools.headingShift ? { canRevert: canEdit, busy: isGlobalPending, onRevert: (unitIds) => revertHeadings(leftShape, unitIds) } : undefined}
                // 벗긴 표의 줄 묶음 머리 "↺ 다시 표로"(F1)와 AI 순서 제안 - Old와 한 단으로 연 New 모두
                // 짝 한글 표 고르기 · 한글 표처럼 하기는 Old 영어 표에만(table-follow 설계 §9) - 한 단으로 연 New 머리에는 붙이지 않는다
                unwrap={{ canRewrap: leftTools.unwrap, busy: isGlobalPending, onRewrap: (tableId) => rewrapTable(leftShape, tableId), ai: leftTools.unwrapAi ? unwrapAi : undefined, lineGrip: leftTools.lineGrip, follow: isSolo ? undefined : tableFollow }}
                // 처리 중인 일 - 누르는 즉시 그 자리 알약과 박스 쉬머, 그 박스만 잠근다(설계 D4)
                pending={mode === "old" ? paperPending : undefined}
                mergeArm={isNewEdit ? null : mergeArm}
                paneRef={oldPaneRef}
                renderPills={(unitId) => {
                  const targets = linkedTargets.get(unitId);
                  // 이은 New 문서 목록 'n ⌄'(F2)는 고른 박스에만 - 다른 박스의 배지는 그대로
                  const badge = targets ? <LinkBadge unitId={unitId} targets={targets} currentDocId={newDocId} onJump={(_unitId, targetId) => showInNew(targetId)} docs={unitId === oldSelectedId ? linkDocs : null} /> : null;
                  // 짝 제안 칩(F2-R4) - 두 박스 모두에, 누르면 그 짝 하나를 맺는다
                  const suggestion = pairSuggestionOf.get(unitId);
                  if (!suggestion) return badge;
                  const mateId = suggestion.koId === unitId ? suggestion.enId : suggestion.koId;
                  return (
                    <>
                      {badge}
                      <PairSuggestChip suggestion={suggestion} mateLabel={unitMap.get(mateId)?.display_id ?? String(mateId)} disabled={isGlobalPending} onPair={(item) => acceptPairSuggestions([item])} />
                    </>
                  );
                }}
                partKeys={partKeys}
                activePart={activePart}
                sheets={oldView && paperModel && activePart !== "body" ? listPartSheets(oldView, paperModel, activePart) : null}
                onPartChange={changePart}
                // 묶음째 고르는 것은 배정 때만 - 짝 고르기(칸 문장끼리도 짝을 맺는다)와 쓴 New 문서 다듬기(배정이 없다)는 칸 문장을 그대로 고른다
                pickWholeBundle={leftTools.wholeBundle && !isLeftPairPick}
                onUnitClick={handleOldClick}
                onUnitContextMenu={(unitId, at, caret) => openCtxMenu(unitId, at, caret)}
                onUnitDoubleClick={leftTools.split ? handleOldDoubleClick : undefined}
                // 번호 칸 - 원문 글자는 그대로 두고 번호 범위만 바꾸는 쪼개기 편집이라 줄의 배정은 그대로다
                numberCell={leftTools.numberCell ? buildNumberCell(leftShape) : undefined}
                onRangeSelect={leftTools.carve && oldView ? (range) => pickCarve(oldView, range) : undefined}
                banner={oldBanner ?? (carveShape !== null && carveShape === leftShape ? carveBanner : null)}
                cut={isNewEdit ? null : cutLine.cut}
                onCutDrag={canEdit ? cutLine.drag : undefined}
                onCutNudge={canEdit ? cutLine.nudge : undefined}
                renderAtCut={() => <CutPop busy={busy} onRun={splitAtCut} onCancel={cutLine.clear} testIdPrefix="assign" />}
                join={leftTools.join ? { busy: isGlobalPending, plan: (firstId, secondId) => planJoinIn(leftShape, firstId, secondId), onJoin: (firstId, secondId, kind) => joinIn(leftShape, firstId, secondId, kind) } : undefined}
                renderUnitActions={renderOldActions}
                band={bandUnitId !== null && nearBand !== null ? { unitId: bandUnitId, node: nearBand } : childOldUnitId !== null ? { unitId: childOldUnitId, node: childBanner(true) } : null}
                figureSource={oldView ? { bundleId, docId: oldView.document.id } : undefined}
                zoom={view.zoomOld}
                onZoom={(dir) => zoomPane("old", dir)}
                dragBoxes={isOldDrag}
                headExtra={
                  canPairView || pairSuggestions.length > 0 ? (
                    <>
                      <PairSuggestAll suggestions={pairSuggestions} disabled={isGlobalPending} onPairAll={() => acceptPairSuggestions(pairSuggestions)} />
                      {canPairView && <PairViewToggle on={false} onToggle={togglePairViewByButton} />}
                    </>
                  ) : undefined
                }
                figures={state.figureTab}
                tableFold={state.oldTableFold}
              />
              {/* 떨어진 짝이 모두 화면 안이면 왼쪽 괄호선 - 안내 줄이 있는 때만(그림 탭 · 출처 없는 New 모드는 없다) */}
              <PairBracket side="old" pickedId={mode === "old" && activePart !== "figures" ? oldSelectedId : null} mateIds={oldMateIds} onShown={(shown) => showBracket("old", oldSelectedId, shown)} />
              {!view.single && (
              <>
              <PaneDivider value={view.split} onCommit={(ratio) => changeView({ split: ratio })} onCollapse={() => changeView({ single: true })} />
              {newDocId === null ? (
                <NewPaneEmpty zoom={view.zoomNew} onGoToBe={() => navigate(getNewDocumentsHref(bundleId))} />
              ) : (
                <>
                  {isComposedDoc ? (
                    <NewPane
                      lineActions={joinLineId !== null ? { targetId: joinLineId, node: renderJoinMenu(true) } : null}
                      bundleId={bundleId}
                      docOptions={newDocOptions}
                      docId={String(newDocId)}
                      onDocChange={(value) => showNewDoc(Number(value))}
                      rows={composedRows}
                      headingNotes={headingNotes}
                      sectionMarks={sectionMarks}
                      rowsKey={!composedDoc ? `${newDocId}:loading` : String(newDocId)}
                      tag={t("assign.composedTag")}
                      joinableIds={joinableIds}
                      onJoinPick={handleJoinPick}
                      live={liveDoc && liveDoc.docId === newDocId ? { seq: liveDoc.seq, targetIds: liveDoc.targetIds } : null}
                      onReveal={(el, flash) => {
                        revealElement(el);
                        if (flash) flashElement(el);
                      }}
                      pickedIds={pickedNew}
                      banner={withFindBand(newAiBanner)}
                      sourceLabel={readSourceLabel}
                      onJumpSource={jumpToOld}
                      zoom={view.zoomNew}
                      onZoom={(dir) => zoomPane("new", dir)}
                      linesOn={view.lines}
                      onToggleLines={() => changeView({ lines: !view.lines })}
                      draft={newDraft}
                      draftSlotKey={draftSlotKey}
                      headExtra={
                        <>
                          {unsourcedChip}
                          {newAiChip}
                        </>
                      }
                      aiFilter={newAiFilter}
                      place={newPlace}
                      composed={
                        composedStrips
                          ? {
                              strips: composedStrips,
                              selectedIds: templateSelected,
                              order:
                                canEdit && shownComposed
                                  ? {
                                      doc: shownComposed,
                                      busy: composedOrder.busy,
                                      pendingIds: composedOrder.pendingIds,
                                      onPlace: (edit, note) => void composedOrder.place(edit, t("assign.composedOrder.moved", { place: note })),
                                      onStyle: pickComposedStyle,
                                    }
                                  : null,
                              ops:
                                canEdit && mode === "old"
                                  ? {
                                      cut: state.composedCut,
                                      cutPop: <CutPop busy={busy} onRun={state.splitComposedAtCut} onCancel={() => state.setComposedCutAt(null)} testIdPrefix="assign" />,
                                      onDoubleClick: state.handleComposedDoubleClick,
                                      onCutDrag: state.dragComposedCut,
                                      plan: state.planComposedGap,
                                      onJoin: state.joinComposed,
                                      busy: isAnyPending,
                                    }
                                  : null,
                            }
                          : null
                      }
                      viewSwitch={
                        composedDoc && templateTitles
                          ? {
                              template: view.newTemplate,
                              onChange: (template) => changeView({ newTemplate: template }),
                              body: (
                                <TemplateView
                                  doc={shownComposed ?? composedDoc}
                                  titles={templateTitles}
                                  selectedIds={templateSelected}
                                  onPickLine={pickTemplateLine}
                                  onMissing={canEdit ? fillTemplateMissing : undefined}
                                  spotProps={newPlace ? readTemplateSpotProps : undefined}
                                  renderGap={newPlace ? renderTemplateGap : undefined}
                                  renderBlock={(item) => (
                                    <NewBundle kind={item.kind === "figure" ? "figure" : "table"} table={item.table} figure={item.figure} caption={item.caption} renumber={item.renumber ?? null} bundleId={bundleId} testId={`assign-new-tpl-block-${item.target_id}`} />
                                  )}
                                  testId="assign-new-tpl"
                                />
                              ),
                            }
                          : null
                      }
                    />
                  ) : (
                    <NewPaper
                      bundleId={bundleId}
                      docOptions={newDocOptions}
                      docId={String(newDocId)}
                      fileId={newFileId ?? 0}
                      onDocChange={(value) => showNewDoc(Number(value))}
                      tag={t("assign.writtenTag")}
                      headExtra={
                        <>
                          {unsourcedChip}
                          {newAiChip}
                        </>
                      }
                      banner={withFindBand(linkWaitBanner("new") ?? (isRightPairPick ? pairBanner : ((isNewEdit ? mergeBanner : null) ?? keyRangeBanner("new") ?? (carveShape !== null && carveShape === rightShape ? carveBanner : null) ?? newAiBanner)))}
                      linesOn={view.lines}
                      onToggleLines={() => changeView({ lines: !view.lines })}
                      onWide={newFileId !== null ? () => openSolo(newFileId) : undefined}
                      zoom={view.zoomNew}
                      onZoom={(dir) => zoomPane("new", dir)}
                      view={newView}
                      model={newModel}
                      tabs={newTabs}
                      placeholder={newLoad.error !== null ? <BundleLoadError error={newLoad.error} onRetry={newLoad.reload} testId="assign-new" /> : <span className="sk h-[480px] w-full" />}
                      overlay={newOverlay}
                      onOpenAiSection={(section) => setAiOpen({ key: aiOpenKey, sections: new Set(openAiSections).add(section) })}
                      cellPickable={isCellPickable}
                      cellDroppable={isOldDrag}
                      onUnlink={canEdit && mode === "old" ? (cellId, unitId) => state.unlinkCell(cellId, unitId) : undefined}
                      sourceLabel={readSourceLabel}
                      onJumpSource={jumpToOld}
                      selectedUnitId={newSelectedId}
                      pickedUnitIds={NO_NUMBERS}
                      checkedRows={newChecks}
                      linkNumbers={newLinkNumbers}
                      held={panel.side === "old" && newUnitId !== null}
                      showUnitIds={showUnitIds}
                      pending={mode === "old" ? paperPending : undefined}
                      mergeArm={isNewEdit ? mergeArm : null}
                      onPick={pickNewBox}
                      // 문장 · 표 칸 · 표 머리 · 제목 모두 한 단으로 연 New와 같은 메뉴(양 단 New에도 칸 메뉴)
                      onContextMenu={canEdit && mode === "old" ? openNewCtxMenu : undefined}
                      cut={isNewEdit ? cutLine.cut : null}
                      onCutDrag={canEdit && isNewEdit ? cutLine.drag : undefined}
                      onCutNudge={canEdit && isNewEdit ? cutLine.nudge : undefined}
                      renderAtCut={() => <CutPop busy={busy} onRun={splitAtCut} onCancel={cutLine.clear} testIdPrefix="assign" />}
                      renderUnitActions={(unitId) => renderPickBar("new", unitId)}
                      // 하위 따라 잇기의 묻는 띠 - 방금 이은 New 박스 바로 아래(F18-R1, D8)
                      band={childNewUnitId !== null ? { unitId: childNewUnitId, node: childBanner(true) } : null}
                      // 손질(lib/doc-tools-model) - Old 용지와 같은 부품, 고치는 문서는 이 New 문서(쪼개기 먼저 §8 4-3). 블록 고름은 Old만이라 New 블록은 접고 펴기와 단추만
                      noise={rightTools.noise && newView ? {
                        canEdit,
                        busy: isGlobalPending,
                        onClear: (unitIds) => clearNoise(newView.document.id, unitIds),
                        onReason: (unitIds) => openNoiseReason(newView.document.id, unitIds),
                        open: tocOpen,
                        selected: null,
                        onToggle: (key) => setTocOpen((open) => toggleTocOpen(open, key)),
                        onPick: ignoreNoisePick,
                        // New 문서의 블록은 HIDDEN - 저절로 숨긴 줄과 손으로 숨긴 구역이 같은 모양이다(F9 D4)
                        tone: "hidden",
                        hidden: { labels: hiddenLabels, onUnhide: (sectionId) => unhideDocSection(newView.document.id, sectionId) },
                      } : undefined}
                      headingShift={rightTools.headingShift ? { canRevert: canEdit, busy: isGlobalPending, onRevert: (unitIds) => revertHeadings(rightShape, unitIds) } : undefined}
                      unwrap={{ canRewrap: rightTools.unwrap, busy: isGlobalPending, onRewrap: (tableId) => rewrapTable(rightShape, tableId), ai: rightTools.unwrapAi ? newUnwrapAi : undefined, lineGrip: rightTools.lineGrip }}
                      numberCell={rightTools.numberCell ? buildNumberCell(rightShape) : undefined}
                      join={rightTools.join ? { busy: isGlobalPending, plan: (firstId, secondId) => planJoinIn(rightShape, firstId, secondId), onJoin: (firstId, secondId, kind) => joinIn(rightShape, firstId, secondId, kind) } : undefined}
                      onRangeSelect={rightTools.carve && newView ? (range) => pickCarve(newView, range) : undefined}
                      onUnitDoubleClick={rightTools.split ? handleNewDoubleClick : undefined}
                      onUnwrapTable={rightTools.unwrap && rightShape ? (tableId) => unwrapTable(rightShape, tableId) : undefined}
                      tableFold={state.newTableFoldShown}
                      // 떨어진 짝 안내 줄 - Old와 같다(누르면 짝으로 가 그 박스를 고른다)
                      pairHint={mode === "old" ? { onGo: goToUnit, isHidden: !isPairHintShown(bracketFor.new, newSelectedId) } : undefined}
                      // 같은 문장 찾기(F7) - 걸린 박스만 제 모양, 곁은 흐린 줄, 나머지는 묶음 줄
                      fold={state.findMatch ? { matchIds: state.findMatch, open: state.findFoldOpen, onOpenChange: state.setFindFoldOpen } : undefined}
                    />
                  )}
                  {!isComposedDoc && <PairBracket side="new" pickedId={mode === "old" ? newSelectedId : null} mateIds={newMateIds} onShown={(shown) => showBracket("new", newSelectedId, shown)} />}
                  <LinkLines pairs={listNewAiLinks(linkPairs, newAiFilter, row?.unitIds ?? [])} focusUnits={highlightIds} focusTargets={liveDoc ? new Set([...pickedNew, ...liveDoc.targetIds]) : pickedNew} visible={view.lines} />
                </>
              )}
              </>
              )}
              </>
              )}
            </div>
          )}
        </div>
        <SideFloat prefs={view} onChange={changeView}>
          {(headEnd) => (
            <>
              {/* 같은 글 모아 확정 판은 오른쪽 칸 자리에 뜬다(D8) - 연 동안 두 용지는 가려지지 않는다 */}
              {state.childPanel !== null ? (
                // 하위 따라 잇기 판도 같은 자리다(F18, D8) - 두 판은 함께 열리지 않는다
                <ChildrenPanel
                  view={state.childPanel.view}
                  hasError={state.childPanel.hasError}
                  oldLabel={state.childPanel.oldLabel}
                  newLabel={state.childPanel.newLabel}
                  sections={state.childPanel.sections}
                  canEdit={canEdit}
                  busy={isAnyPending}
                  currentKey={state.childPanel.currentKey}
                  swapKey={state.childPanel.swapKey}
                  headEnd={headEnd}
                  onToggleLine={state.toggleChildRow}
                  onShow={state.showChildLine}
                  onOpenSwap={state.openChildSwap}
                  onSwap={state.swapChild}
                  onOpenSections={state.openChildSections}
                  onPickSection={state.pickChildSection}
                  onConfirm={state.confirmChildren}
                  onClose={state.closeChildren}
                />
              ) : state.identicalPanel !== null ? (
                <IdenticalPanel
                  groups={state.identicalGroups}
                  counts={state.identicalCounts}
                  canEdit={canEdit}
                  busy={isAnyPending}
                  currentKey={state.identicalPanel.currentKey}
                  headEnd={headEnd}
                  onToggleLine={state.toggleIdenticalRow}
                  onToggleGroup={state.toggleIdenticalDoc}
                  onShow={state.showIdenticalLine}
                  onConfirm={state.confirmIdentical}
                  onClose={state.closeIdentical}
                />
              ) : (
                <AssignSidePanel state={state} headEnd={headEnd} />
              )}
              <AssignHelp />
            </>
          )}
        </SideFloat>
      </div>
      {joinLineId === null && renderJoinMenu(false)}
      {ctxMenu && ctxSections && (
        <AssignContextMenu
          key={ctxMenu.seq}
          anchor={ctxMenu.anchor}
          readCover={() => (rowMap.get(ctxMenu.rowKey)?.unitIds ?? []).flatMap((id) => [...document.querySelectorAll<HTMLElement>(`[data-testid="assign-paper-piece-${id}"]`)])}
          click={ctxMenu.click}
          sections={ctxSections}
          side={ctxSide}
          readReach={readCtxReach}
          onPick={runCtx}
          onClose={() => setCtxMenu(null)}
        />
      )}
      {state.isLeftoverOpen && (
        <LeftoverTranslations
          items={state.leftovers}
          busy={isAnyPending}
          onSettle={(item, action) => state.settleTranslations([item], action)}
          onGo={state.goToTranslation}
          onClose={() => state.setLeftoverSheet(false)}
        />
      )}
      {acceptKind && (
        <AcceptSuggestionsModal
          bundleId={bundleId}
          kind={acceptKind}
          document={acceptDoc}
          onAccept={(ids, reason) => acceptAll(acceptKind, ids, reason)}
          onClose={() => setAcceptKind(null)}
        />
      )}
      {pairFollowAsk && <PairFollowModal options={pairFollowAsk.options} onPick={state.answerPairFollow} onClose={state.cancelPairFollow} />}
      {hideAsk && (
        <ConfirmModal
          title={t("assign.hideSection.askTitle")}
          summary={t("assign.hideSection.askBody", { n: hideAsk.linkCount })}
          confirmLabel={t("assign.hideSection.askConfirm")}
          testId="assign-hide-confirm"
          onConfirm={state.answerHideAsk}
          onClose={state.cancelHideAsk}
        />
      )}
      {tableAsk && (
        <ConfirmModal
          title={t("assign.tableLink.askTitle")}
          summary={t("assign.tableLink.askBody", { n: tableAsk.count })}
          confirmLabel={t("assign.tableLink.askConfirm")}
          testId="assign-table-link-confirm"
          onConfirm={state.answerTableAsk}
          onClose={state.cancelTableAsk}
        />
      )}
      {editConfirm && (
        <ConfirmModal
          {...describeEditConfirm(editConfirm)}
          testId="assign-edit-confirm"
          onConfirm={state.answerEditConfirm}
          onClose={state.cancelEditConfirm}
        />
      )}
      {resetScope && bundle && (
        <ResetModal
          bundleId={bundleId}
          scope={resetScope}
          revision={bundle.revision}
          onRun={(revision) => state.runReset(resetScope, revision)}
          onClose={() => setResetScope(null)}
        />
      )}
      {remarkEdit?.kind === "row" && row && (
        <RemarkModal
          key={row.key}
          title={t("remark.title")}
          initial={reasonNow}
          requiredMessage={remarkEdit.need ? t(`remark.need.${remarkEdit.need}`) : null}
          confirmLabel={t(remarkEdit.then === "hold" ? "remark.saveHold" : remarkEdit.then === "confirm" ? "remark.saveConfirm" : "common.save")}
          testId="assign-remark-modal"
          onClose={state.closeRemark}
          onConfirm={state.confirmRemark}
        />
      )}
      {remarkEdit?.kind === "noise" && (
        <RemarkModal
          title={t("assign.noise.modalTitle")}
          initial={remarkEdit.initial}
          requiredMessage={null}
          intro={<p className="text-xs text-ink-2">{t(remarkEdit.isMixed ? "assign.noise.modalMixed" : "assign.noise.modalIntro", { n: remarkEdit.unitIds.length })}</p>}
          confirmLabel={t("common.save")}
          testId="assign-noise-modal"
          onClose={state.closeNoiseReason}
          onConfirm={state.confirmNoiseReason}
        />
      )}
      {remarkEdit?.kind === "new" && (
        <RemarkModal
          title={t("remark.title")}
          initial={newRemarks[remarkEdit.targetId] ?? writtenMap.get(remarkEdit.targetId)?.remark ?? ""}
          requiredMessage={null}
          confirmLabel={t("common.save")}
          testId="assign-remark-modal"
          onClose={() => {
            focusAfterRef.current = "assign-mark-new";
            setRemarkEdit(null);
          }}
          onConfirm={(text) => {
            const targetId = remarkEdit.targetId;
            focusAfterRef.current = "assign-mark-new";
            setRemarkEdit(null);
            setNewRemarks((prev) => ({ ...prev, [targetId]: text }));
          }}
        />
      )}
      {leaveTo !== null && (
        <ConfirmModal
          title={t("assign.leaveTitle")}
          summary={t("assign.leaveBody", { n: unsavedCount })}
          confirmLabel={t("assign.leaveConfirm")}
          danger
          testId="assign-leave"
          onConfirm={() => {
            const href = leaveTo;
            setLeaveTo(null);
            setDrafts({});
            // 이미 누른 판단은 버리지 않는다 - 큐가 떠난 뒤에도 마저 보낸다
            navigate(href, { immediate: true });
          }}
          onClose={() => setLeaveTo(null)}
        />
      )}
      {bulk && (
        <BulkModal
          count={pickedOld.size}
          onClose={() => setBulk(null)}
          onConfirm={(bulkReason) => state.runBulkDelete([...pickedOld], bulkReason)}
        />
      )}
    </>
  );
}




interface BulkModalProps {
  count: number;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

function BulkModal({ count, onClose, onConfirm }: BulkModalProps) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  return (
    <Modal
      title={t("classify.bulkDeleteTitle")}
      onClose={onClose}
      testId="assign-bulk-modal"
      footer={
        <>
          <button type="button" className="btn" data-testid="assign-bulk-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn danger"
            data-testid="assign-bulk-confirm"
            onClick={() => onConfirm(reason.trim())}
          >
            <Trash2 size={16} strokeWidth={1.5} aria-hidden />
            {t("classify.bulkRun", { n: count })}
          </button>
        </>
      }
    >
      <div className="grid gap-1.5 rounded-md bg-sunken px-3 py-2.5 text-[13px] leading-5 text-ink-2">{t("classify.bulkBody", { n: count })}</div>
      {/* 하나씩 저장할 때의 Remark 창과 같은 칸·최근 사유 - 이 창 안에서 바로 쓴다(창 위에 창을 열지 않는다) */}
      <label className="grid gap-1">
        <span className="text-xs text-ink-2">{t("classify.reason")}</span>
        <textarea
          rows={3}
          className="block w-full resize-y rounded-md border border-line-2 bg-surface px-2 py-[5px] text-[13px] leading-[19px] text-ink focus:border-accent focus:outline-none"
          data-testid="assign-bulk-reason"
          placeholder={t("remark.blankDelete")}
          value={reason}
          maxLength={REMARK_MAX_LENGTH}
          autoFocus
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <RecentRemarks testId="assign-bulk-recent" onPick={setReason} />
    </Modal>
  );
}