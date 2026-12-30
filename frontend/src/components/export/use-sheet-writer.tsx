// 결과 표에서 두 칸(Change summary · Justification)을 바로 쓰기(사용자 결정 2026-12-29) - Export 표와 배정 화면 바닥 시트가 함께 쓴다.
// 어느 칸을 쓰고 있나 · 지금 자리 · "빈 칸만" · 다음에 갈 칸을 여기서 정하고, 저장은 화면이 준 save가 한다(Export는 바로, 바닥 시트는 쓰기 줄).
// 쓴 글은 저장과 다시 받기를 기다리지 않고 표에 겹쳐 보인다 - Enter로 이어 쓰는 손이 끊기지 않게. 어느 칸이 빈 칸인지는 서버 값(meta.missing_cols)이다.
"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";

import { PickFlyout } from "@/components/assign/pick-flyout";
import { CellEditor, TranslationMark, type CellEditorHandle, type LeaveHow, type OpenHow } from "@/components/export/cell-editor";
import { readTextSources, useTextEdit, type SaveTexts } from "@/components/export/use-text-edit";
import { showToast } from "@/components/ui/toast";
import type { PickField, TextLang } from "@/lib/api-assign";
import type { PreviewRow, PreviewSheet } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { buildTextChange, getFlyAnchor, readTextLang, saveTextLang, type RowEdit, type TextDraft } from "@/lib/row-card-model";
import { applyTexts, countMissing, filterMissingRows, findCellBelow, findFirstMissing, findNextMissing, findRow, findSideCell, getTextKey, isPartialCell, listRowCards, listRowKeys, readTextField, type CellRef } from "@/lib/sheet-edit-model";
import { useAiTextOpener } from "@/lib/use-ai-text-watch";
import { useCellGlide } from "@/lib/use-cell-glide";
import { dropTranslation, getTranslationKey, readAskedText, settleTranslation, useTranslations, type Translation } from "@/lib/translations";
import { useLoaded } from "@/lib/use-loaded";

/** 표(SheetPreview)가 칸을 그릴 때 읽는 것 */
export interface SheetCells {
  /** 지금 자리 - 다 쓰고 닫아도 마지막 자리에 남는다 */
  here: CellRef | null;
  /** 쓰고 있는 칸과 그 입력 */
  active: CellRef | null;
  editor: ReactNode;
  onOpen: (cell: CellRef, how: OpenHow) => void;
  /** 떠난 칸에서 이어지는 영문으로 바꾸기의 표시 - 없으면 null */
  renderMark: (cell: CellRef) => ReactNode;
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
  /** AI가 다른 내용이라고 본 매핑을 고치러 - 배정 화면에서 그 As-is 문단을 고른다 */
  onRepick: (paragraphId: number) => void;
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

const NO_MARKS: ReadonlyMap<string, CellTranslation> = new Map();

interface CellTranslation {
  cell: CellRef;
  row: PreviewRow;
  field: PickField;
  key: string;
  translation: Translation;
}

const getCellKey = (cell: CellRef) => `${cell.row}:${cell.column}`;

/** 표의 칸마다 이어지는 영문으로 바꾸기 - 칸의 글이 청한 글 그대로일 때만. 한 카드가 두 행으로 갈리면 첫 행에만 */
function listCellTranslations(bundleId: number, sheet: PreviewSheet | null, translations: ReadonlyMap<string, Translation>): ReadonlyMap<string, CellTranslation> {
  if (sheet === null || translations.size === 0) return NO_MARKS;
  const keys = listRowKeys(sheet.rows);
  const marks = new Map<string, CellTranslation>();
  const seen = new Set<string>();
  sheet.rows.forEach((row, index) => {
    const rowKey = keys[index];
    if (rowKey === null) return;
    for (const column of row.meta?.edit_cols ?? []) {
      const field = readTextField(sheet, column);
      if (field === null) continue;
      const key = getTranslationKey(bundleId, field, listRowCards(row));
      const translation = translations.get(key);
      if (translation === undefined || seen.has(key) || translation.source !== readAskedText(row.cells[column])) continue;
      seen.add(key);
      const cell = { row: rowKey, column };
      marks.set(getCellKey(cell), { cell, row, field, key, translation });
    }
  });
  return marks;
}

export function useSheetWriter(input: SheetWriterInput): SheetWriter {
  const { bundleId, revision, canWrite } = input;
  const { t } = useI18n();
  const [texts, setTexts] = useState<ReadonlyMap<string, Written>>(new Map());
  const [kept, setKept] = useState<readonly number[] | null>(null);
  const [active, setActive] = useState<{ cell: CellRef; start: TextDraft } | null>(null);
  const [here, setHere] = useState<CellRef | null>(null);
  const [isListOpen, setListOpen] = useState(false);
  const [wanted, setWanted] = useState<PickField | null>(null);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);
  const [openMark, setOpenMark] = useState<string | null>(null); // 펼친 영문의 칸 - null이면 저절로(쓰는 칸이 없을 때 맨 먼저 도착한 것, 접은 것은 빼고)
  const [folded, setFolded] = useState<ReadonlySet<Translation>>(new Set()); // 접은 영문 - 칸에 표시만 남고 저절로 다시 펼치지 않는다
  const translations = useTranslations();
  const refused = useRef(new Map<string, TextDraft>()); // 저장이 거절된 글 - 그 칸을 다시 열면 그대로 있다
  const editor = useRef<CellEditorHandle>(null);
  const glide = useCellGlide();
  const saving = useRef<Promise<unknown>>(Promise.resolve()); // 마지막 저장 - 저장은 차례로 가니 이것이 끝나면 앞의 것도 끝났다

  const written = useMemo(() => {
    if (input.sheet === null) return null;
    return applyTexts(input.sheet, new Map([...texts].filter(([, item]) => item.since === null || item.since > revision).map(([key, item]) => [key, item.text])));
  }, [input.sheet, texts, revision]);
  const sheet = useMemo(() => (written === null || kept === null ? written : filterMissingRows(written, new Set(kept))), [written, kept]);
  const marks = useMemo(() => listCellTranslations(bundleId, sheet, translations), [bundleId, sheet, translations]);
  // 다른 칸을 쓰는 동안에는 저절로 펼치지 않는다 - 바로 아래 칸을 쓰고 있으면 덮는다
  const shownMark = openMark ?? (active !== null ? null : ([...marks].find(([, mark]) => mark.translation.english !== null && !folded.has(mark.translation))?.[0] ?? null));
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
  const dialog = useTextEdit({ bundleId, outputLang: input.outputLang, onSave: store, onChanged: input.onChanged, onRepick: input.onRepick });
  // 청해 둔 AI 글의 알림에서 - 이 표에 그 행이 있으면 여기서 연다. 칸에 쓰는 중이면 그 글을 덮지 않는다
  useAiTextOpener(async (place) => {
    const row = place.bundleId === bundleId && canWrite ? sheet?.rows.find((item) => listRowCards(item).includes(place.cardId)) : undefined;
    if (sheet === null || row === undefined) return "none";
    if (active !== null) return "busy";
    await saving.current; // 방금 떠난 칸의 글이 저장된 뒤에 읽는다 - 앞 글로 열리지 않게
    dialog.openAsked(sheet, row, place.cardId);
    return "opened";
  });

  /** 저장한다 - 표에는 바로 보이고, 거절되면 겹친 글을 걷는다. To-be마다 따로 쓴 글은 서버가 한 칸으로 이어 다시 보낸다 */
  async function store(row: PreviewRow, edits: readonly RowEdit[]): Promise<number | null> {
    const cardId = row.meta?.card_id ?? null;
    if (sheet === null || cardId === null) return null;
    const typed = edits.filter((item) => item.isFill !== true); // 빈 곳 채우기는 표의 글을 바꾸지 않는다
    const [change] = typed;
    const next = typed.length === 1 && change.cardIds.length === listRowCards(row).length ? { change_summary: change.change.change_summary?.text, justification: change.change.justification_extra } : {};
    const items = row.cells.flatMap((before, column) => {
      const field = readTextField(sheet, column);
      const text = field === null ? undefined : (next as Partial<Record<PickField, string>>)[field];
      return field === null || text === undefined ? [] : [{ field, before, key: getTextKey(row, column), item: { text, since: null } as Written }];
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
    if (kept !== null) {
      setKept([...kept, cardId]);
      input.onFilter?.([...kept, cardId]);
    }
    const request = input.save({ cardIds: listRowCards(row), isAdded: row.meta?.paragraph_id === null, seen: Object.fromEntries(items.map((item) => [item.field, item.before])) }, edits);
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
    if (how === "window" || isPartialCell(row, cell.column)) {
      setActive(null);
      void saving.current.then(() => dialog.open(sheet, row, field, draft)); // 창은 서버의 글을 읽는다 - 방금 쓴 칸의 저장이 끝난 뒤에
      return;
    }
    glide.depart();
    setActive({ cell, start: refused.current.get(getTextKey(row, cell.column)) ?? { text: row.cells[cell.column], picked: null } });
    setListOpen(how === "list");
  }

  async function write(cell: CellRef, row: PreviewRow, field: PickField, draft: TextDraft) {
    const key = getTextKey(row, cell.column);
    refused.current.delete(key);
    if ((await store(row, [{ cardIds: listRowCards(row), change: buildTextChange(field, draft) }])) !== null) return;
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
    settleTranslation(getTranslationKey(bundleId, field, listRowCards(row)), text);
    setOpenMark(null);
    const isChanged = text !== row.cells[cell.column].trim();
    if (isChanged) void write(cell, row, field, draft);
    else refused.current.delete(getTextKey(row, cell.column));
    if (how === "close") return;
    // 빈 칸만을 켰을 때만 빈 칸을 찾아 가고, 아니면 바로 아래로(사용자 결정 2026-12-30)
    const next = how !== "next" ? findSideCell(sheet, cell, how === "back") : kept === null ? findCellBelow(sheet, cell) : findNextMissing(sheet, cell);
    if (next !== null) {
      open(next, "write");
      return;
    }
    if (how !== "next") return;
    const left = missing - (isChanged && text !== "" && row.meta?.missing_cols?.includes(cell.column) === true ? 1 : 0);
    showToast(left <= 0 ? t("export.cell.none") : t(kept === null ? "export.cell.lastRow" : "export.cell.last", { n: left }), "info");
  }

  /** 쓰지 않은 칸의 Ctrl+Z - 여기서 쓴 것이 있을 때만 그 마지막 저장을 되돌린다. 연 칸이 여기서 쓴 칸이면 닫는다(되돌린 글이 떠날 때 다시 저장되지 않게) */
  function undoWritten(cell: CellRef): boolean {
    if (texts.size === 0) return false;
    const row = sheet === null ? null : findRow(sheet, cell.row);
    const isOwn = row !== null && texts.has(getTextKey(row, cell.column));
    if (isOwn) {
      setActive(null);
      setListOpen(false);
    }
    input.onUndo();
    return isOwn;
  }

  /** 펼친 영문을 접는다 - 도착해 있는 것은 모두 접은 것으로 친다(하나를 접자마자 다른 칸의 것이 펼쳐지지 않게) */
  function foldMarks() {
    setOpenMark(null);
    setFolded(new Set([...marks.values()].map((mark) => mark.translation).filter((translation) => translation.english !== null)));
  }

  function setFiltered(isOn: boolean) {
    setKept(isOn ? [] : null);
    setWanted(null);
    input.onFilter?.(isOn ? [] : null);
  }

  const activeField = active === null || sheet === null ? null : readTextField(sheet, active.cell.column);
  const activeRow = active === null || sheet === null ? null : findRow(sheet, active.cell.row);
  const activeCards = activeRow === null ? [] : listRowCards(activeRow);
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
      renderMark: (cell) => {
        const at = getCellKey(cell);
        const mark = marks.get(at);
        if (mark === undefined) return null;
        const { english } = mark.translation;
        return (
          <TranslationMark
            translation={mark.translation}
            isOpen={shownMark === at}
            testId="sheet-cell-mark"
            onToggle={() => (shownMark === at ? foldMarks() : setOpenMark(at))}
            onFold={foldMarks}
            onPut={() => {
              dropTranslation(mark.key);
              setOpenMark(null);
              if (english !== null) void write(mark.cell, mark.row, mark.field, { text: english, picked: null });
            }}
            onDismiss={() => {
              dropTranslation(mark.key);
              setOpenMark(null);
            }}
          />
        );
      },
      onOpen: (cell, how) => {
        editor.current?.close();
        open(cell, how);
      },
      editor: active !== null && activeField !== null && (
        <CellEditor
          key={`${active.cell.row}:${active.cell.column}`}
          ref={editor}
          field={activeField}
          place={{ bundleId, cardIds: activeCards }}
          start={active.start}
          hasSide={findSideCell(sheet, active.cell, false) !== null}
          hasBack={findSideCell(sheet, active.cell, true) !== null}
          isMissing={activeRow?.meta?.missing_cols?.includes(active.cell.column) === true}
          isMissingOnly={kept !== null}
          isListOpen={isListOpen}
          onArrive={glide.arrive}
          testId="sheet-cell"
          onList={setListOpen}
          onLeave={(draft, how) => leave(active.cell, draft, how)}
          onCancel={() => {
            const row = findRow(sheet, active.cell.row);
            if (row !== null) {
              refused.current.delete(getTextKey(row, active.cell.column));
              settleTranslation(getTranslationKey(bundleId, activeField, listRowCards(row)), row.cells[active.cell.column]);
            }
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
