// 결과 표에서 두 칸(Change summary · Justification)을 바로 쓰기(사용자 결정 2026-12-29) - Export 표와 배정 화면 바닥 시트가 함께 쓴다.
// 어느 칸을 쓰고 있나 · 지금 자리 · "빈 칸만" · 다음에 갈 칸을 여기서 정하고, 저장은 화면이 준 save가 한다(Export는 바로, 바닥 시트는 쓰기 줄).
// 쓴 글은 저장과 다시 받기를 기다리지 않고 표에 겹쳐 보인다 - Enter로 이어 쓰는 손이 끊기지 않게. 어느 칸이 빈 칸인지는 서버 값(meta.missing_cols)이다.
"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";

import { PickFlyout } from "@/components/assign/pick-flyout";
import { CellEditor, type CellEditorHandle, type LeaveHow, type OpenHow } from "@/components/export/cell-editor";
import { readTextSources, useTextEdit, type SaveTexts } from "@/components/export/use-text-edit";
import { showToast } from "@/components/ui/toast";
import type { PickField, TextLang } from "@/lib/api-assign";
import type { PreviewRow, PreviewSheet } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { buildTextChange, getFlyAnchor, readTextLang, saveTextLang, type RowTextChange, type TextDraft } from "@/lib/row-card-model";
import { applyTexts, countMissing, filterMissingRows, findFirstMissing, findNextMissing, findRow, findSideCell, getTextKey, readPlace, readTextField, type CellRef } from "@/lib/sheet-edit-model";
import { useLoaded } from "@/lib/use-loaded";

/** 표(SheetPreview)가 칸을 그릴 때 읽는 것 */
export interface SheetCells {
  /** 지금 자리 - 다 쓰고 닫아도 마지막 자리에 남는다 */
  here: CellRef | null;
  /** 쓰고 있는 칸과 그 입력 */
  active: CellRef | null;
  editor: ReactNode;
  onOpen: (cell: CellRef, how: OpenHow) => void;
}

interface SheetWriterInput {
  bundleId: number;
  outputLang: TextLang;
  /** 서버가 준 표(바닥 시트는 지금 문서의 행만) - 두 글 칸이 없는 시트면 null */
  sheet: PreviewSheet | null;
  /** 그 표를 지은 revision */
  revision: number;
  canWrite: boolean;
  save: SaveTexts;
  /** 화면의 되돌리기(Ctrl+Z) - 저장하고 넘어온 칸에 아직 아무것도 쓰지 않았을 때 */
  onUndo: () => void;
  /** 표를 다시 읽는다 */
  onChanged: () => void;
  /** 칸을 열었다 - 바닥 시트가 위 Tree의 고름을 맞춘다 */
  onEnter?: (row: PreviewRow) => void;
  /** 빈 칸만을 켜고 껐다 · 켠 동안 썼다 - 쓴 카드 목록, 껐으면 null */
  onFilter?: (kept: readonly number[] | null) => void;
  /** 서버가 센 빈 칸 수 - 표에 다 실리지 않는 긴 묶음. 없으면 표에서 센다 */
  total?: number;
}

export interface SheetWriter {
  /** 그릴 표 - 쓴 글을 겹치고 빈 칸만이면 거른 것 */
  sheet: PreviewSheet | null;
  cells: SheetCells | undefined;
  missing: number;
  isFiltered: boolean;
  isWriting: boolean;
  setFiltered: (isOn: boolean) => void;
  /** 빈 칸만을 켜고 그 글의 첫 빈 칸을 연다 */
  openFirst: (field: PickField) => void;
  /** 창 · Pick list - 표 밖에 그린다 */
  node: ReactNode;
}

interface Written {
  text: string;
  /** 이 revision부터는 서버의 표에 들어 있다 - 저장하는 중이면 null */
  since: number | null;
}

export function useSheetWriter(input: SheetWriterInput): SheetWriter {
  const { bundleId, revision, canWrite } = input;
  const { t } = useI18n();
  const [texts, setTexts] = useState<ReadonlyMap<string, Written>>(new Map());
  const [filled, setFilled] = useState<ReadonlySet<string>>(new Set()); // 이 화면에서 채운 빈 칸 - 자리 수 "3 / 10"의 전체가 줄지 않게
  const [kept, setKept] = useState<readonly number[] | null>(null);
  const [active, setActive] = useState<{ cell: CellRef; start: TextDraft } | null>(null);
  const [here, setHere] = useState<CellRef | null>(null);
  const [isListOpen, setListOpen] = useState(false);
  const [wanted, setWanted] = useState<PickField | null>(null);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);
  const refused = useRef(new Map<string, TextDraft>()); // 저장이 거절된 글 - 그 칸을 다시 열면 그대로 있다
  const editor = useRef<CellEditorHandle>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve()); // 마지막 저장 - 저장은 차례로 가니 이것이 끝나면 앞의 것도 끝났다

  const written = useMemo(() => {
    if (input.sheet === null) return null;
    return applyTexts(input.sheet, new Map([...texts].filter(([, item]) => item.since === null || item.since > revision).map(([key, item]) => [key, item.text])));
  }, [input.sheet, texts, revision]);
  const sheet = useMemo(() => (written === null || kept === null ? written : filterMissingRows(written, new Set(kept))), [written, kept]);
  const missing = written === null || input.sheet === null ? 0 : (input.total ?? countMissing(input.sheet)) - countMissing(input.sheet) + countMissing(written);

  // 카드의 "여기서 쓰기" - 그 글의 첫 빈 칸이 실린 표가 오면 연다(긴 묶음은 빈 행만 새로 받는다)
  const first = wanted === null || sheet === null ? null : findFirstMissing(sheet, wanted);
  if (first !== null) {
    setWanted(null);
    setHere(first);
    setActive({ cell: first, start: { text: "", picked: null } });
  }

  const lang = langChoice ?? readTextLang(bundleId, input.outputLang);
  const sources = useLoaded((signal) => readTextSources(bundleId, signal), isListOpen ? `${bundleId}|${revision}` : null);
  const dialog = useTextEdit({ bundleId, outputLang: input.outputLang, onSave: store, onChanged: input.onChanged });

  function readKey(row: PreviewRow, column: number): string {
    return getTextKey(row.meta?.card_id ?? -1, column);
  }

  /** 저장한다 - 표에는 바로 보이고, 거절되면 겹친 글을 걷는다 */
  async function store(row: PreviewRow, change: RowTextChange): Promise<number | null> {
    const cardId = row.meta?.card_id ?? null;
    if (sheet === null || cardId === null) return null;
    const next = { change_summary: change.change_summary?.text, justification: change.justification_extra };
    const items = row.cells.flatMap((before, column) => {
      const field = readTextField(sheet, column);
      const text = field === null ? undefined : next[field];
      return field === null || text === undefined ? [] : [{ field, before, key: getTextKey(cardId, column), isMissing: row.meta?.missing_cols?.includes(column) === true, item: { text, since: null } as Written }];
    });
    const put = (update: (item: Written) => Written | null) =>
      setTexts((prev) => {
        const map = new Map(prev);
        for (const { key, item } of items) {
          if (map.get(key) !== item) continue; // 그사이 같은 칸을 또 썼다
          const value = update(item);
          if (value === null) map.delete(key);
          else map.set(key, value);
        }
        return map;
      });
    setTexts((prev) => new Map([...prev, ...items.map(({ key, item }) => [key, item] as const)]));
    setFilled((prev) => new Set([...prev, ...items.filter((item) => item.isMissing).map((item) => item.key)]));
    if (kept !== null) {
      setKept([...kept, cardId]);
      input.onFilter?.([...kept, cardId]);
    }
    const request = input.save({ cardId, isAdded: row.meta?.paragraph_id === null, seen: Object.fromEntries(items.map((item) => [item.field, item.before])) }, change);
    saving.current = request;
    const since = await request;
    put((item) => (since === null ? null : { ...item, since }));
    return since;
  }

  function open(cell: CellRef, how: OpenHow, draft?: TextDraft) {
    const row = sheet === null ? null : findRow(sheet, cell.row);
    const field = sheet === null ? null : readTextField(sheet, cell.column);
    if (sheet === null || row === null || field === null) return;
    setWanted(null);
    setHere(cell);
    input.onEnter?.(row);
    // 색 있는 비교 글과 Excel 한계에서 잘린 글은 표의 글이 전부가 아니다 - 온 글이 있는 창에서 고친다
    const isPartial = row.segments?.[cell.column] !== undefined || row.over_limit?.includes(cell.column) === true;
    if (how === "window" || isPartial) {
      setActive(null);
      void saving.current.then(() => dialog.open(sheet, row, field, draft)); // 창은 서버의 글을 읽는다 - 방금 쓴 칸의 저장이 끝난 뒤에
      return;
    }
    setActive({ cell, start: refused.current.get(readKey(row, cell.column)) ?? { text: row.cells[cell.column], picked: null } });
    setListOpen(how === "list");
  }

  async function write(cell: CellRef, row: PreviewRow, field: PickField, draft: TextDraft) {
    const key = readKey(row, cell.column);
    refused.current.delete(key);
    if ((await store(row, buildTextChange(field, draft))) !== null) return;
    refused.current.set(key, draft);
    setHere((now) => now ?? cell);
    setActive((now) => now ?? { cell, start: draft }); // 다른 칸을 쓰는 중이면 그대로 두고, 이 칸을 다시 열 때 글이 돌아온다
  }

  function leave(cell: CellRef, draft: TextDraft, how: LeaveHow) {
    const row = sheet === null ? null : findRow(sheet, cell.row);
    const field = sheet === null ? null : readTextField(sheet, cell.column);
    setActive(null);
    setListOpen(false);
    if (sheet === null || row === null || field === null) return;
    const text = draft.text.trim();
    const isChanged = text !== row.cells[cell.column].trim();
    if (isChanged) void write(cell, row, field, draft);
    else refused.current.delete(readKey(row, cell.column));
    if (how === "close") return;
    const next = how === "next" ? findNextMissing(sheet, cell) : findSideCell(sheet, cell, how === "back");
    if (next !== null) {
      open(next, "write");
      return;
    }
    if (how !== "next") return;
    const left = missing - (isChanged && text !== "" && row.meta?.missing_cols?.includes(cell.column) === true ? 1 : 0);
    showToast(left <= 0 ? t("export.cell.none") : t("export.cell.last", { n: left }), "info");
  }

  /** 쓰지 않은 칸의 Ctrl+Z - 여기서 쓴 것이 있을 때만 그 마지막 저장을 되돌린다. 연 칸이 여기서 쓴 칸이면 닫는다(되돌린 글이 떠날 때 다시 저장되지 않게) */
  function undoWritten(cell: CellRef): boolean {
    if (texts.size === 0) return false;
    const row = sheet === null ? null : findRow(sheet, cell.row);
    const isOwn = row !== null && texts.has(readKey(row, cell.column));
    if (isOwn) {
      setActive(null);
      setListOpen(false);
    }
    input.onUndo();
    return isOwn;
  }

  function setFiltered(isOn: boolean) {
    setKept(isOn ? [] : null);
    setWanted(null);
    input.onFilter?.(isOn ? [] : null);
  }

  const activeField = active === null || sheet === null ? null : readTextField(sheet, active.cell.column);
  return {
    sheet,
    missing,
    isFiltered: kept !== null,
    isWriting: active !== null,
    setFiltered,
    openFirst: (field) => {
      if (kept === null) setFiltered(true);
      setWanted(field);
    },
    cells: !canWrite || sheet === null || sheet.column_keys?.includes("justification") !== true ? undefined : {
      here,
      active: active?.cell ?? null,
      onOpen: (cell, how) => {
        editor.current?.close();
        open(cell, how);
      },
      editor: active !== null && activeField !== null && (
        <CellEditor
          key={`${active.cell.row}:${active.cell.column}`}
          ref={editor}
          field={activeField}
          start={active.start}
          place={readPlace(sheet, active.cell, filled)}
          hasSide={findSideCell(sheet, active.cell, false) !== null}
          hasBack={findSideCell(sheet, active.cell, true) !== null}
          isListOpen={isListOpen}
          testId="sheet-cell"
          onList={setListOpen}
          onLeave={(draft, how) => leave(active.cell, draft, how)}
          onCancel={() => {
            const row = findRow(sheet, active.cell.row);
            if (row !== null) refused.current.delete(readKey(row, active.cell.column));
            setActive(null);
            setListOpen(false);
          }}
          onUndo={() => undoWritten(active.cell)}
          onWindow={(draft) => open(active.cell, "window", draft)}
        />
      ),
    },
    node: (
      <>
        {dialog.node}
        {isListOpen && activeField !== null && (
          <PickFlyout
            anchor={getFlyAnchor("cell", activeField)}
            field={activeField}
            sources={sources.data ?? { lists: null, justifications: [], summaries: [] }}
            ai={null}
            lang={lang}
            onLang={(next) => {
              setLangChoice(next);
              saveTextLang(bundleId, next);
            }}
            onPick={(item) => {
              setListOpen(false);
              editor.current?.put(item);
            }}
            onClose={() => {
              setListOpen(false);
              editor.current?.focus();
            }}
          />
        )}
      </>
    ),
  };
}

/** 표 위의 "빈 칸만 n" - 켜면 쓸 칸이 빈 행만 남고, 쓴 행은 끌 때까지 그 자리에 있다 */
export function MissingToggle({ writer, testId }: { writer: SheetWriter; testId: string }) {
  const { t } = useI18n();
  if (writer.cells === undefined) return null;
  return (
    <button
      type="button"
      className="sv-missing"
      aria-pressed={writer.isFiltered}
      data-zero={writer.missing === 0 ? "" : undefined}
      disabled={writer.missing === 0 && !writer.isFiltered}
      data-testid={testId}
      onClick={() => writer.setFiltered(!writer.isFiltered)}
    >
      <i aria-hidden />
      {t("export.missing.only")}
      <b>{writer.missing}</b>
    </button>
  );
}
