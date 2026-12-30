// 시트 하나의 미리보기 - 서버가 지은 머리 · 행 · 흐린 칸 · 띠를 그대로 그린다(파일과 같은 모양, 띠와 흐림은 화면만).
// 시트마다 앞 500행만 실려 온다 - 더 있으면 아래에 그 수를 알린다(파일에는 모두 있다). 배정 화면 바닥 시트(Result preview)도 이 표를 쓴다 - 고른 묶음의 행만 진하게(currentGroups),
// 호버 연결이 짚은 묶음의 행은 점선 테(linkedGroups), 그때만 행이 `data-hv`로 짚힌다(Export 화면에는 없다).
// 서식 있는 칸(Change summary - row.segments)은 서버가 계산한 조각을 파일과 같은 색으로 그린다: 빠진 글 빨강 취소선 · 더한 글 초록 · 같은 글 그대로(화면은 계산하지 않는다, G15).
// 9열 시트(사용자 요청 2026-12-12 H1): 칸마다 읽을 폭을 지키고 창이 좁으면 차례대로 줄다가(SHRINK_STEPS) 그래도 모자라면 가로로 굴린다(남는 폭은 Change summary · Justification이 받는다). 상자 어디든 끌어 옮기고(Alt+끌기는 글 긁기),
// 가로 자리와 "폭에 맞추기"(옛 모양 - 창 폭에 눌러 담기, SheetFitToggle)는 표마다 기억한다(lib/sheet-view-prefs.ts). 긴 글 칸은 4줄 + Show more(펼쳐도 200px 안에서 굴림).
// To-be 세 칸은 묶음(meta.groups)으로 그린다 - 문서마다 표의 줄 하나(<tr>)를 두고 나머지 칸은 그 줄들을 덮는다(rowSpan). 그래야 문서 번호 · 제목 · Step No.의 높이가 저절로 맞는다(target-cells.tsx).
// To-be마다 글이 다른 칸(서버의 mixed_cols)은 덮지 않고 줄마다 그 To-be의 글을 그린다(meta.places) - 그 줄에서 바로 쓰면 그 To-be의 글만 바뀌고, Compare의 창도 누른 줄의 To-be에서 시작한다(사용자 결정 2026-12-31).
// 두 글 칸은 그 자리에서 쓴다(cells - use-sheet-writer.tsx, 사용자 결정 2026-12-29). 여는 것은 칸의 단추와 두 번 누르기(사용자 요청 2026-12-30)고 칸을 누르고 끄는 것은 표 옮기기 그대로다: 써야 하는 빈 칸에 주황 점, 지금 쓰는 행 · 칸 머리를 진하게. 글이 같은 행 채우기(fill)는 머리 아래 줄과 미리 보이는 글이다.
// To-be 띠의 "Excel 모양"(excel-look.tsx)은 지금 보이는 행을 파일의 글과 칸 폭으로 보인다 - 창은 표 틀 밖에 그린다.
// 마우스가 있는 행 · 열과 같은 To-be 문서는 sheet-pointer.ts가 칠하고, 오른쪽 단추 메뉴(go - sheet-menu.tsx)로 Assign의 그 문단이나 같은 문서의 다른 행으로 간다.
// 문단 시트(배정 화면 바닥 시트의 문단 탭)는 문단 하나를 한 덩이로 보인다 - 문단 사이만 진한 선, 제목 줄은 굵게, To-be 쪽 번호는 결과 표와 같은 필(data-paragraphs).
"use client";

import { FoldHorizontal } from "lucide-react";
import { Fragment, useCallback, useRef, type CSSProperties, type ReactNode } from "react";

import { CellTools } from "@/components/export/cell-editor";
import { useExcelLook } from "@/components/export/excel-look";
import type { SheetFill } from "@/components/export/fill-unchanged";
import { useSheetMenu, type SheetGo } from "@/components/export/sheet-menu";
import { StepHead, useStepRange, type SheetSteps } from "@/components/export/step-pills";
import { renderOpen, TargetCell } from "@/components/export/target-cells";
import type { SheetCells } from "@/components/export/use-sheet-writer";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { LONG_TEXT_CHARS, ShowMore } from "@/components/ui/show-more";
import { Tooltip } from "@/components/ui/tooltip";
import type { PreviewSheet } from "@/lib/api-export";
import {
  buildColumnWidths, buildReadableColumns, hideBandColumns, ID_COLUMN_KEYS, isGroupStart, isSharedCell, listBandTones, listFrozenOffsets, listTargetLines, PARAGRAPH_COLUMN_KEYS, readCellIndent, readCellSegments, readPlaceText, splitBandsAt, TARGET_COLUMN_KEYS,
} from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { readSheetLeft, setSheetFit, useSheetFit, useSheetTitle, writeSheetLeft } from "@/lib/sheet-view-prefs";
import { listRowKeys, readTextField } from "@/lib/sheet-edit-model";
import { buildSheetNav, type SheetNav, type SheetSpot } from "@/lib/sheet-nav";
import { useGrabPan } from "@/lib/use-grab-pan";

const WIDE_COLUMNS = 6; // 이보다 열이 많은 시트는 좁은 창에서 가로로 굴린다(9열 Restructuring · Documents)
const CELL_PAD_PX = 5; // 칸 왼쪽 여백 - styles/sheet.css의 .sv-t td padding과 같은 값
// 열 열쇠마다 최소 폭(px) - 문서 번호 칸은 11px 글꼴로 16자 + 좌우 여백 10px(Q8), Ver.는 머리 글 "Ver."가 한 줄에 들 만큼. 늘리면 Simple Description 칸이 그만큼 준다
const COLUMN_MIN_PX: Readonly<Record<string, number>> = { sop_no: 115, doc_no: 115, version: 34 };
const INDENT_STEP_PX = 12; // 들여쓰기 한 단계(문단 시트의 Text 칸) - 파일의 맞춤 indent와 같은 단계 수
// 열 열쇠마다 읽을 폭(px, H1) - 11px 글꼴로 Simple Description 한 줄 약 45자, Change summary · Justification 약 35자, To-be Step No.는 알약 둘이 한 줄에. 합 1,382px - 줄이면 긴 칸이 다시 길게 늘어진다
export const READABLE_PX: Readonly<Record<string, number>> = { sop_no: 115, version: 40, step_no: 76, description: 280, doc_no: 115, title: 140, to_step_no: 176, change: 220, justification: 220 };
// 창이 좁을 때 줄어드는 차례와 가장 좁은 폭(px, 사용자 결정 2026-12-30) - 합 1,114px이라 1280 창(틀 약 1,150px)까지 아홉 칸이 다 보이고, 더 좁으면 가로로 굴린다.
// 두 글 칸이 마지막인 것은 220px보다 좁으면 입력 칸이 칸보다 크게 뜨기 때문이다(cell-editor.tsx NARROW_CELL_PX) - 1440 창에서는 앞의 두 칸만 줄어 그대로다
export const SHRINK_STEPS: readonly Readonly<Record<string, number>>[] = [{ description: 200, title: 96 }, { to_step_no: 92 }, { change: 190, justification: 190 }];
export const GROW_KEYS = ["change", "justification"]; // 창이 넓으면 남는 폭을 받는 칸(사용자 요청 "뒤 두 칸을 넓게")
const FROZEN_KEYS = ["sop_no", "version", "step_no"]; // 끌어 옮겨도 왼쪽에 붙어 있는 칸 - 어느 줄인지 보이게(H1). 합 231px
const PARAGRAPH_WIDTHS = ["72px", "132px", "auto", "56px"]; // 문단 시트 - 남는 폭은 모두 글 칸이
const NO_COLUMNS: ReadonlySet<number> = new Set();
const SHOW_MORE_LINES = 4; // 긴 글 칸(LONG_TEXT_CHARS 넘음)을 접어 보일 줄 수
const SHOW_MORE_OPEN_PX = 200; // 펼친 칸의 최대 높이 - 32,000자 칸을 표에 다 펼치지 않는다

/** 칸의 글 - 서식 있는 칸은 서버가 계산한 조각을 그대로 칠한다 */
function renderCellText(text: string, segments: ReturnType<typeof readCellSegments>): ReactNode {
  if (segments === null) return text;
  return segments.map((segment, at) => (
    <span key={at} className="sv-seg" data-kind={segment.kind}>
      {segment.text}
    </span>
  ));
}

/** 이 시트에 읽을 폭 배치가 있나 - 없으면 폭에 맞추기 단추도 없다(9열 Restructuring만 있다) */
function getReadableColumns(sheet: PreviewSheet, hidden: ReadonlySet<number> = NO_COLUMNS) {
  const keys = sheet.column_keys?.filter((_, column) => !hidden.has(column)) ?? null;
  return sheet.headers.length > WIDE_COLUMNS ? buildReadableColumns(keys, READABLE_PX, GROW_KEYS, SHRINK_STEPS) : null;
}

/** 화면 머리 줄 오른쪽에 두는 "폭에 맞추기" 단추 - 표(viewKey = 그 SheetPreview의 testId)와 같은 기억을 읽고 쓴다 */
export function SheetFitToggle({ sheet, viewKey, testId }: { sheet: PreviewSheet | null | undefined; viewKey: string; testId: string }) {
  const { t } = useI18n();
  const isFit = useSheetFit(viewKey);
  if (sheet === null || sheet === undefined || getReadableColumns(sheet) === null) return null;
  return (
    <Tooltip label={isFit ? t("export.preview.fitOn") : t("export.preview.fitOff")}>
      <button
        type="button"
        className="btn ghost h-7 flex-none sv-fit"
        aria-pressed={isFit}
        data-testid={testId}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setSheetFit(viewKey, !isFit)}
      >
        <FoldHorizontal size={14} strokeWidth={1.75} aria-hidden />
        {t("export.preview.fit")}
      </button>
    </Tooltip>
  );
}

interface SheetPreviewProps {
  sheet: PreviewSheet;
  testId: string;
  /** 진하게 칠할 행의 As-is 묶음(meta.paragraph_id) - 배정 화면의 고른 묶음 */
  currentGroups?: ReadonlySet<number>;
  /** 호버로 짚힌 묶음(배정 화면) - 주면 행이 짚기 자리(data-hv)가 되고, 든 묶음의 행을 칠한다 */
  linkedGroups?: ReadonlySet<number>;
  /** 오른쪽 단추 메뉴로 가는 곳 - 없으면 브라우저의 메뉴 그대로. As-is가 없는 행("-")의 문서 번호는 글쇠로도 연다 */
  go?: SheetGo;
  /** 메뉴가 갈 곳을 따로 센다(문단 탭) - 없으면 결과 표의 것(buildSheetNav) */
  readNav?: (spot: SheetSpot) => SheetNav | null;
  /** 두 글 칸을 이 자리에서 쓴다(use-sheet-writer.tsx) - 없으면 읽기만 */
  cells?: SheetCells;
  /** "글이 같은 행 채우기"가 열려 있다 - 대상 행(서버의 meta.fill_cols)에 들어갈 글을 미리 보인다. 그동안 칸 쓰기는 쉰다 */
  fill?: SheetFill;
  /** To-be Step No.를 줄여 쓴다(use-step-levels.tsx) - 없으면 읽기만. 채우기가 열린 동안은 쉰다 */
  steps?: SheetSteps;
  /** To-be 띠에 "Excel 모양" 단추를 둔다(excel-look.tsx) - 결과 시트만 */
  hasExcelLook?: boolean;
}

export function SheetPreview({ sheet, testId, currentGroups, linkedGroups, go, readNav, cells, fill, steps: wantedSteps, hasExcelLook = false }: SheetPreviewProps) {
  const { t } = useI18n();
  const columnCount = sheet.headers.length;
  const isWide = columnCount > WIDE_COLUMNS;
  const isFit = useSheetFit(testId);
  const isTitleShown = useSheetTitle(testId);
  const titleColumn = isTitleShown || sheet.column_keys?.includes("to_step_no") !== true ? -1 : sheet.column_keys.indexOf("title"); // To-be Title만 - 문단 시트의 title은 그대로
  const hidden = titleColumn < 0 ? NO_COLUMNS : new Set([titleColumn]);
  const columns = sheet.headers.map((_, column) => column).filter((column) => !hidden.has(column));
  const readable = isFit ? null : getReadableColumns(sheet, hidden);
  const ratios = sheet.widths.length === columnCount ? sheet.widths : sheet.headers.map(() => 1);
  const isParagraphs = sheet.column_keys?.[0] === PARAGRAPH_COLUMN_KEYS[0];
  const widths = isParagraphs ? PARAGRAPH_WIDTHS : readable?.widths ?? buildColumnWidths(columns.map((column) => ratios[column]), sheet.column_keys === null ? null : columns.map((column) => sheet.column_keys?.[column] ?? ""), COLUMN_MIN_PX);
  const dividers = new Set(sheet.divider_cols ?? []);
  const pan = useGrabPan();
  const steps = fill === undefined ? wantedSteps : undefined;
  const area = useRef<HTMLDivElement>(null);
  const range = useStepRange(steps, area);
  const menu = useSheetMenu({ go, readNav: readNav ?? ((spot) => buildSheetNav(sheet, spot)), testId });
  const look = useExcelLook({ sheet, isOn: hasExcelLook, testId, onOpen: go?.onEnter });
  const frozen = readable === null ? [] : listFrozenOffsets(sheet.column_keys ?? null, READABLE_PX, FROZEN_KEYS);
  const lastFrozen = frozen.length - 1;
  const frozenPx = lastFrozen < 0 ? 0 : frozen[lastFrozen] + (READABLE_PX[FROZEN_KEYS[lastFrozen]] ?? 0); // 띠 라벨이 그 오른쪽에 붙는다
  const freezeAt = (column: number) => (column < frozen.length ? { "data-freeze": column === frozen.length - 1 ? "last" : "", style: { left: frozen[column] } } : {});
  const idColumns = sheet.column_keys?.map((key) => ID_COLUMN_KEYS.has(key)) ?? [];
  const bandTones = listBandTones(sheet.bands, columnCount);
  const rowKeys = listRowKeys(sheet.rows);
  const here = fill === undefined ? (cells?.here ?? null) : null;
  const tip = useDelegatedTip(); // 말줄임된 문서 번호 · To-be 열기 단추의 설명
  // 지난 가로 자리로 - 표가 이미 그려진 뒤라 넘치는 만큼만 먹는다(다 들면 0). 붙을 때와 표 모양(폭에 맞추기 켬/끔 - 표 폭이 바뀐다)이 바뀔 때만.
  // 렌더마다 새 함수면 React가 매번 다시 붙이며 scrollLeft를 써 배치를 강제한다(배정 화면은 호버마다 다시 그린다)
  const panLayout = isWide ? (isFit ? "fit" : "readable") : null;
  const restoreLeft = useCallback(
    (element: HTMLDivElement | null) => {
      if (element !== null && panLayout !== null) element.scrollLeft = readSheetLeft(testId);
    },
    [panLayout, testId],
  );
  return (
    <>
    <div className="sv" {...tip.handlers} {...range}>
      {tip.node}
      {menu.node}
      <div
        ref={restoreLeft}
        className="sv-frame"
        role="region"
        aria-label={sheet.name}
        tabIndex={0}
        data-testid={`${testId}-sheet`}
        data-pan={isWide ? "" : undefined}
        onScroll={isWide ? (event) => writeSheetLeft(testId, event.currentTarget.scrollLeft) : undefined}
        {...(isWide ? pan : {})}
      >
        <div ref={area} className="sv-area" hidden aria-hidden data-testid={`${testId}-area`} />
        <table
          className="sv-t"
          data-wide={isWide ? "" : undefined}
          data-layout={readable === null ? undefined : "readable"}
          data-filling={fill === undefined ? undefined : ""}
          data-paragraphs={isParagraphs ? "" : undefined}
          {...menu.tableProps}
          style={readable === null ? undefined : ({ "--sv-total": `${readable.total}px`, "--sv-frozen": `${frozenPx}px` } as CSSProperties)}
        >
          <colgroup>
            {widths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            {sheet.bands.length > 0 && (
              <tr>
                {splitBandsAt(hideBandColumns(sheet.bands, hidden), frozen.length).map((band, index) => (
                  <th key={index} colSpan={band.span} className="sv-band" data-tone={band.tone} data-freeze={band.isFrozen ? "last" : undefined}>
                    {band.tone === "tobe" && look.button !== null ? (
                      <span className="sv-band-row">
                        <span className="sv-band-label">{band.label}</span>
                        {look.button}
                      </span>
                    ) : (
                      <span className="sv-band-label">{band.label}</span>
                    )}
                  </th>
                ))}
              </tr>
            )}
            <tr data-testid={`${testId}-headers`}>
              {columns.map((index) => (
                <th key={index} className="sv-head" scope="col" data-c={index} data-divide={dividers.has(index) ? "" : undefined} data-here={here?.column === index ? "" : undefined} {...freezeAt(index)}>
                  {steps !== undefined && sheet.column_keys?.[index] === "to_step_no" ? <StepHead label={sheet.headers[index]} steps={steps} testId={`${testId}-step-head`} /> : sheet.headers[index]}
                </th>
              ))}
            </tr>
            {fill?.renderRow(columns.filter((column) => readTextField(sheet, column) === null).length)}
          </thead>
          <tbody>
            {sheet.rows.length === 0 ? (
              <tr>
                <td colSpan={Math.max(columns.length, 1)} className="sv-empty" data-testid={`${testId}-no-rows`}>
                  {t("export.preview.noRows")}
                </td>
              </tr>
            ) : (
              sheet.rows.map((row, index) => {
                const paragraphId = row.meta?.paragraph_id ?? null; // To-be에만 있는 행은 As-is 묶음이 없다
                const tobeId = go === undefined ? null : (row.meta?.tobe_paragraph_id ?? null);
                const openColumn = tobeId === null ? -1 : row.cells.findIndex((text) => text !== "" && text !== "-");
                const rowKey = rowKeys[index];
                // 커서가 다른 문단으로 옮겨 갔으면(바닥 시트) 지난 자리는 지금 자리가 아니다
                const isHere = here !== null && here.row === rowKey && (currentGroups === undefined || paragraphId === null || currentGroups.has(paragraphId));
                const lines = listTargetLines(row);
                const rowProps = {
                  "data-r": index,
                  "data-here": isHere ? "" : undefined,
                  "data-target": fill !== undefined && (row.meta?.fill_cols?.length ?? 0) > 0 ? "" : undefined,
                  "data-group-start": isGroupStart(sheet.rows, index) ? "" : undefined,
                  "data-title": isParagraphs && isGroupStart(sheet.rows, index) && row.cells[1] !== "" ? "" : undefined,
                  "data-cur": paragraphId !== null && currentGroups?.has(paragraphId) ? "" : undefined,
                  "data-linked": paragraphId !== null && linkedGroups?.has(paragraphId) ? "" : undefined,
                  "data-hv": paragraphId !== null && linkedGroups !== undefined ? `g:${paragraphId}` : undefined,
                  "data-lines": lines.length > 1 ? lines.length : undefined,
                };
                const rowTestId = (at: number) => (at === 0 ? `${testId}-row-${index}` : `${testId}-row-${index}-line-${at}`);
                const activeAt = (column: number) => (cells !== undefined && fill === undefined && rowKey !== null && cells.active?.row === rowKey && cells.active.column === column ? cells.active : null);
                // 칸 하나로 쓰는 중에 다시 받아 나뉜 칸이 되었으면 입력을 둔 채로 있는다 - 떠날 때 use-sheet-writer.tsx가 가른다
                const isSplitText = (column: number) => {
                  const active = activeAt(column);
                  return (active === null || active.card !== undefined) && readPlaceText(row, column, 0) !== null;
                };
                const isTarget = (column: number) => lines.length > 0 && TARGET_COLUMN_KEYS.has(sheet.column_keys?.[column] ?? "");
                const renderTarget = (column: number, at: number) => (
                  <TargetCell
                    key={column}
                    line={lines[at]}
                    columnKey={sheet.column_keys?.[column] ?? ""}
                    isSplit={at > 0 && lines[at].isHead}
                    isTitleHidden={hidden.size > 0}
                    cellProps={{
                      "data-c": String(column),
                      "data-band": bandTones[column] ?? undefined,
                      "data-divide": dividers.has(column) ? "" : undefined,
                      "data-over-limit": row.over_limit?.includes(column) === true ? "" : undefined,
                    }}
                    onOpen={tobeId === null ? undefined : () => go?.onTobe(tobeId)}
                    openTestId={`${testId}-row-${index}-open`}
                    steps={steps}
                    at={{ row: index, group: row.meta?.groups?.indexOf(lines[at].group) ?? 0 }}
                  />
                );
                const renderCell = (column: number, at: number) => {
                    if (isTarget(column)) return renderTarget(column, at);
                    const place = isSplitText(column) ? readPlaceText(row, column, at) : null;
                    const text = place !== null ? place.text : (row.cells[column] ?? "");
                    const segments = place !== null ? place.segments : readCellSegments(row, column);
                    const indent = readCellIndent(row, column);
                    const isOverLimit = row.over_limit?.includes(column) === true; // 서버가 한계에서 자른 칸 - 파일에도 같은 경고 바탕
                    const field = readTextField(sheet, column);
                    const fillText = fill !== undefined && field !== null && row.meta?.fill_cols?.includes(column) === true ? fill.texts[field].trim() : "";
                    const isEditable = cells !== undefined && fill === undefined && rowKey !== null && row.meta?.edit_cols?.includes(column) === true && (place === null || place.cardId !== null);
                    const active = activeAt(column);
                    const isActive = isEditable && active !== null && (place === null || place.cardId === active.card);
                    const cell = { row: rowKey ?? "", column, card: place?.cardId ?? undefined };
                    const header = place === null ? sheet.headers[column] : [sheet.headers[column], lines[at].doc?.doc_no, lines[at].group.steps[0]?.text].filter(Boolean).join(" ");
                    return (
                      <td
                        key={column}
                        data-c={column}
                        onDoubleClick={
                          isEditable && !isActive
                            ? (event) => {
                                if (event.target instanceof Element && event.target.closest("button") === null) cells.onOpen(cell, "write");
                              }
                            : undefined
                        }
                        rowSpan={place === null && lines.length > 1 ? lines.length : undefined}
                        data-part={place !== null && at > 0 ? "split" : undefined}
                        data-divide={dividers.has(column) ? "" : undefined}
                        data-edit={isEditable ? "" : undefined}
                        data-active={isActive ? "" : undefined}
                        data-fill={fillText !== "" ? "" : undefined}
                        data-testid={isEditable ? `${rowTestId(at)}-cell-${column}` : undefined}
                        data-band={bandTones[column] ?? undefined}
                        data-shared={isSharedCell(row, column) ? "" : undefined}
                        data-rich={segments === null ? undefined : ""}
                        data-id={idColumns[column] === true ? "" : undefined}
                        data-over-limit={isOverLimit ? "" : undefined}
                        data-tip={idColumns[column] === true && text !== "" ? text : isOverLimit ? t("export.preview.overLimit") : undefined}
                        data-tip-clip={idColumns[column] === true ? "" : undefined}
                        {...freezeAt(column)}
                        style={{ ...freezeAt(column).style, ...(indent > 0 ? { paddingLeft: CELL_PAD_PX + indent * INDENT_STEP_PX } : {}) }}
                      >
                        {text.length > LONG_TEXT_CHARS && idColumns[column] !== true ? (
                          <ShowMore lines={SHOW_MORE_LINES} openMaxHeight={SHOW_MORE_OPEN_PX}>
                            {renderCellText(text, segments)}
                          </ShowMore>
                        ) : tobeId !== null && column === openColumn ? (
                          renderOpen(text, t("export.preview.openTobe"), `${testId}-row-${index}-open`, () => go?.onTobe(tobeId))
                        ) : isParagraphs && column === 1 && bandTones[column] === "tobe" && text !== "" ? (
                          <span className="sv-step">{text}</span>
                        ) : (
                          renderCellText(text, segments)
                        )}
                        {fillText}
                        {cells !== undefined && row.meta?.missing_cols?.includes(column) === true && <i className="sv-todo" role="img" aria-label={t("export.cell.todo")} data-tip={t("export.cell.todo")} />}
                        {(at === 0 || isEditable) && rowKey !== null && !isActive && row.meta?.edit_cols?.includes(column) === true && fill === undefined && cells?.renderMark(cell, at === 0)}
                        {isActive ? cells.editor : isEditable && <CellTools column={column} header={header} testId={rowTestId(at)} onOpen={(how) => cells.onOpen(cell, how)} />}
                      </td>
                    );
                };
                return (
                <Fragment key={rowKey ?? index}>
                <tr {...rowProps} data-testid={rowTestId(0)}>
                  {columns.map((column) => renderCell(column, 0))}
                </tr>
                {lines.slice(1).map((line, at) => (
                  <tr key={at} {...rowProps} data-line={at + 1} data-more="">
                    {columns.filter((column) => isTarget(column) || isSplitText(column)).map((column) => renderCell(column, at + 1))}
                  </tr>
                ))}
                </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {sheet.total > sheet.rows.length && (
        <p className="text-[13px] text-ink-2" data-testid={`${testId}-truncated`}>
          {t("export.preview.truncated", { n: sheet.rows.length, total: sheet.total })}
        </p>
      )}
    </div>
    {look.node}
    </>
  );
}
