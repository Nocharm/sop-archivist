// Assign 화면의 한 부분 - page.tsx의 그리기에서 글자 그대로 옮겼다(쪼개기, 신뢰 기반 계획 스텝 4). 상태와 동작은 useAssignPage()가 준다.
"use client";

import { BookMarked, Captions, Columns2, Combine, Image as FigureIcon, Languages, LayoutList, Link2, Redo2, Square, Trash2, Undo2, WandSparkles, XCircle } from "lucide-react";
import { MissingWarnings } from "@/components/assign/missing-warnings";
import { AssignMoreMenu } from "@/components/assign/more-menu";
import { PendingCount, PendingTrigger } from "@/components/assign/pending-count";
import { ReadOnlyNote } from "@/components/read-only-note";
import { FilterChip } from "@/components/status";
import { Tooltip } from "@/components/ui/tooltip";
import { loadBundle } from "@/lib/bundle-store";
import type { BulkAction } from "@/lib/multi-pick-model";

import { type AssignPageState, FILTERS, FILTER_ICON } from "./use-assign-page";

export function AssignBar({ state }: { state: AssignPageState }) {
  const {
    t, bundleId, bundle, canEdit, docs, oldDocIds, aiOn, rowMap, rowOfUnit, mode, filter, counts, applyFilter, checked,
    viewOf, setManualOldDoc, oldView, view, changeView, aiMenuItems, undoState, canUndoNow, queueGlobal, setBulk, identicalPanel, identicalCounts, openIdentical, closeIdentical, setResetScope,
    selectRow, goToUnit, refPendingIds, captionPendingKeys, splitPendingIds, readPendingItem, selectNextSplit, selectNextRef,
    selectNextCaption, runUndoStep, progress, leftovers, setLeftoverSheet, bulkMerge, bulkUnwrap, runBulkMerge, runBulkUnwrap, bulkClear, bulkLangKo, bulkLangEn, bulkActions, bulkSide, runBulkClear, runBulkLang,
  } = state;

  /** 여럿 고른 줄의 단추 - 차례는 listBulkActions(Old: 삭제 · 배정 취소 · 언어 · 합치기 · 표 벗기기, New: 합치기 · 표 벗기기 · 언어). 못 하는 것은 흐리게 + 까닭 툴팁(쪼개기 먼저 설계 §9, 명세 G1) */
  const renderBulkButton = (action: BulkAction) => {
    if (action === "delete") {
      return (
        <button key={action} type="button" className="btn h-7" data-testid="assign-bulk-delete" onClick={() => setBulk("delete")}>
          <Trash2 size={14} strokeWidth={1.5} aria-hidden />
          {t("classify.deleted")}
        </button>
      );
    }
    const lang = action === "lang_ko" ? "ko" : "en";
    const spec = {
      unassign: { plan: bulkClear, icon: XCircle, label: "assign.bulk.unassign", testId: "assign-bulk-unassign", run: runBulkClear },
      lang_ko: { plan: bulkLangKo, icon: Languages, label: "assign.bulk.langKo", testId: "assign-bulk-lang-ko", run: () => runBulkLang(lang) },
      lang_en: { plan: bulkLangEn, icon: Languages, label: "assign.bulk.langEn", testId: "assign-bulk-lang-en", run: () => runBulkLang(lang) },
      merge: { plan: bulkMerge, icon: Combine, label: "assign.bulk.merge", testId: "assign-bulk-merge", run: runBulkMerge },
      unwrap: { plan: bulkUnwrap, icon: LayoutList, label: "assign.bulk.unwrap", testId: "assign-bulk-unwrap", run: runBulkUnwrap },
    }[action];
    const { plan, icon: Icon } = spec;
    if (plan === null) return null;
    return (
      <Tooltip key={action} label={plan.ok ? "" : t(plan.reasonKey)} suppressed={plan.ok}>
        <button type="button" className={action === "unassign" ? "btn danger-soft h-7" : "btn h-7"} aria-disabled={plan.ok ? undefined : "true"} data-testid={spec.testId} onClick={() => plan.ok && spec.run()}>
          <Icon size={14} strokeWidth={1.5} aria-hidden />
          {t(spec.label)}
        </button>
      </Tooltip>
    );
  };

  const bar = (
    <div className="assign-bar" data-testid="assign-bar">
      <div className="flex flex-wrap gap-1" role="tablist" data-testid="assign-filters">
        {FILTERS.filter((item) => item !== "ai_suggested" || counts.ai_suggested > 0).map((item) => {
          return (
            <FilterChip
              key={item}
              tone={item}
              label={item === "all" ? t("assign.acc.all") : item === "ai_suggested" ? t("assign.filter.suggested") : t(`status.unit.${item}`)}
              count={counts[item]}
              selected={mode === "old" && filter === item}
              onClick={() => applyFilter(item)}
              testId={`assign-filter-${item}`}
              icon={FILTER_ICON[item]}
              // 도구 줄이 좁으면(1120 창) 이름을 숨겨 아이콘 + 수 + 툴팁 - 오른쪽 묶음이 두 번째 줄로 내려가지 않게(components.css @container assign-bar)
              shrinks
            />
          );
        })}
      </div>
      <span className="text-xs tabular-nums text-ink-3" data-testid="assign-progress">
        {t("assign.progress", { done: progress.done, total: progress.total })}
      </span>
      {/* 그림은 진행 수에 들지 않는다 - 따로 세어 옆에(아이콘 + 수, 올리면 글) */}
      {progress.figuresTotal > 0 && (
        <Tooltip label={t("progress.figures", { m: progress.figuresDone, n: progress.figuresTotal })}>
          <span className="inline-flex items-center gap-1 text-xs tabular-nums text-ink-3" data-testid="assign-figures">
            <FigureIcon size={13} strokeWidth={1.5} aria-label={t("progress.figures", { m: progress.figuresDone, n: progress.figuresTotal })} />
            {t("assign.progress", { done: progress.figuresDone, total: progress.figuresTotal })}
          </span>
        </Tooltip>
      )}
      <ReadOnlyNote bundle={bundle} testId="assign" />
      {/* 오른쪽 묶음은 한 요소로 - 줄이 넘치면 통째로 다음 줄 오른쪽 끝으로 간다 */}
      <div className="assign-bar-end" data-testid="assign-bar-end">
        {/* 한 단 · 양 단 - 문서 하나만 넓게 보거나 두 문서를 나란히(글쇠 V). 읽기만 하는 사람에게도 보인다 */}
        <span className="view-toggle" role="group" aria-label={t("assign.view.group")} data-testid="assign-view">
          <Tooltip label={t("assign.view.oneTip")}>
            <button type="button" aria-pressed={view.single} aria-label={t("assign.view.one")} data-testid="assign-view-one" onClick={() => changeView({ single: true })}>
              <Square size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
          <Tooltip label={t("assign.view.twoTip")}>
            <button type="button" aria-pressed={!view.single} aria-label={t("assign.view.two")} data-testid="assign-view-two" onClick={() => changeView({ single: false })}>
              <Columns2 size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
        </span>
        {/* 그다음 - 오른쪽 묶음이 줄을 넘겨도 늘 같은 자리 */}
        {canEdit && (
          <span className="flex items-center gap-1">
            <Tooltip label={t("assign.undo")}>
              <button type="button" className="btn icon h-7 w-7" aria-label={t("assign.undo")} data-testid="assign-undo" disabled={!canUndoNow} onClick={() => runUndoStep("undo")}>
                <Undo2 size={14} strokeWidth={1.5} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip label={t("assign.redo")}>
              <button type="button" className="btn icon h-7 w-7" aria-label={t("assign.redo")} data-testid="assign-redo" disabled={!undoState.canRedo} onClick={() => runUndoStep("redo")}>
                <Redo2 size={14} strokeWidth={1.5} aria-hidden />
              </button>
            </Tooltip>
            {/* 박스가 없는 대기(되돌리기 · 장벽 뒤에 쌓인 글쇠) - 박스의 칩과 같은 꼴 */}
            {queueGlobal !== null && (
              <span className="pending-pill queue-chip queue-global" role="status" data-kind={queueGlobal.kind} data-testid="assign-queue-global">
                {queueGlobal.text}
              </span>
            )}
          </span>
        )}
        {bulkSide === "old" && canEdit && (
          <span className="flex items-center gap-1.5 text-xs" data-testid="assign-bulk">
            <span className="text-ink-2">{t("classify.pickedCount", { n: checked.size })}</span>
            {bulkActions.map(renderBulkButton)}
          </span>
        )}
        {/* New에서 여럿 고름(Old와 같은 Shift · Ctrl/⌘ · ⇧G, 양 단 · 한 단) - 수와 합치기 · 표 벗기기 · 언어. Old도 여럿 골랐으면 Old 바가 맡는다(New 여럿은 이을 New) */}
        {bulkSide === "new" && canEdit && (
          <span className="flex items-center gap-1.5 text-xs" data-testid="assign-bulk-new">
            <span className="text-ink-2">{t("classify.pickedCount", { n: state.checkedNew.size })}</span>
            {bulkActions.map(renderBulkButton)}
          </span>
        )}
        {/* 확인할 것 - 아이콘 + 수(올리면 이름), 누르면 그 줄 목록 창. 누락 경고는 문서별 확인 창 */}
        {aiOn && splitPendingIds.length > 0 && (
          <PendingCount icon={WandSparkles} tone="ai" words={t("assign.pending.split")} label={t("ai.pendingCount", { n: splitPendingIds.length })} items={splitPendingIds.map(readPendingItem)} onGo={goToUnit} onNext={selectNextSplit} testId="assign-split-pending" />
        )}
        {canEdit && refPendingIds.length > 0 && (
          <PendingCount icon={BookMarked} tone="ref" words={t("assign.pending.ref")} label={t("assign.ref.pendingCount", { n: refPendingIds.length })} items={refPendingIds.map(readPendingItem)} onGo={goToUnit} onNext={selectNextRef} testId="assign-ref-pending" />
        )}
        {canEdit && captionPendingKeys.length > 0 && (
          <PendingCount
            icon={Captions}
            tone="warn"
            words={t("assign.pending.caption")}
            label={t("assign.caption.pendingCount", { n: captionPendingKeys.length })}
            items={captionPendingKeys.flatMap((key) => {
              const unitId = rowMap.get(key)?.unitIds[0];
              return unitId === undefined ? [] : [readPendingItem(unitId)];
            })}
            onGo={goToUnit}
            onNext={selectNextCaption}
            testId="assign-caption-pending"
          />
        )}
        {/* 같은 글 n건(F6-R4) - 누르면 오른쪽 칸 자리에 모아 확정 판이 열린다(다시 누르면 닫힌다). 확인할 것들과 같은 아이콘 + 수 알약이다 -
            글 단추는 위쪽 줄을 채워, 옆 알약이 호버로 이름을 펼칠 때 줄이 흔들렸다. data-ready는 기본으로 켜지는 줄(꺼진 채 열리는 줄 · 잠긴 줄을 뺀 것) - 스모크가 읽는다 */}
        {canEdit && identicalCounts.total > 0 && (
          <PendingTrigger
            icon={Link2}
            tone="ref"
            count={identicalCounts.total}
            words={t("assign.src.identical")}
            label={t("assign.identical", { n: identicalCounts.total })}
            pressed={identicalPanel !== null}
            data={{ "data-count": identicalCounts.total, "data-ready": identicalCounts.on }}
            onClick={() => (identicalPanel === null ? openIdentical() : closeIdentical())}
            testId="assign-identical"
          />
        )}
        {/* 남은 AI 번역 - 숨긴 기능의 자료가 있을 때만. 검토 요청을 막아 여기서 정한다 */}
        {canEdit && leftovers.length > 0 && (
          <button type="button" className="btn h-7 text-st-ai" data-testid="assign-leftover-open" onClick={() => setLeftoverSheet(true)}>
            <Languages size={14} strokeWidth={1.5} aria-hidden />
            {t("assign.openTranslation.title", { n: leftovers.length })}
          </button>
        )}
        {/* 누락 의심 경고 - 확인이 남아 있을 때만 보인다(검토 요청 조건). 원문 자리를 보거나 그 자리에서 확인한다 */}
        <MissingWarnings
          bundleId={bundleId}
          docs={docs.data ?? []}
          canEdit={canEdit}
          onShow={(item) => {
            const unit = item.warning.block_id === null ? undefined : viewOf(item.docId)?.units.find((candidate) => candidate.block_id === item.warning.block_id);
            const key = unit ? rowOfUnit.get(unit.id) : undefined;
            if (key === undefined) {
              // 그 자리에 단위가 없으면(통째로 빠진 글) 문서만 연다
              if (!oldDocIds.includes(item.docId)) return false;
              setManualOldDoc(item.docId);
              return true;
            }
            selectRow(key);
            return true;
          }}
          onChanged={() => {
            docs.reload();
            void loadBundle(bundleId);
          }}
        />
        <AssignMoreMenu
          canEdit={canEdit}
          aiItems={aiOn ? aiMenuItems : []}
          resetDocument={oldView ? { id: oldView.document.id, label: oldView.document.doc_code || oldView.document.file_name } : null}
          onReset={setResetScope}
        />
      </div>
    </div>
  );

  return bar;
}
