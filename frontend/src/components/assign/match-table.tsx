// 바닥 시트 Match 탭의 표(사용자 결정 2026-12-30) - As-is 글과 간 To-be 글을 결과 표와 같은 꼴(.sv-t)로 나란히: 띠 · 어두운 머리 · 문서마다 가른 To-be 줄 · Step No. 필.
// 행과 줄은 lib/match-model.ts가 편다. 읽기만 한다 - 행을 누르면 그 As-is로, To-be 글을 누르면 그 To-be로 가고, 오른쪽 단추 메뉴는 결과 표와 같다(useSheetMenu).
"use client";

import { UserRoundPen } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { formatChipTip, formatTodoTip, StatusChip } from "@/components/assign/status-chip";
import { useSheetMenu } from "@/components/export/sheet-menu";
import { LONG_TEXT_CHARS, ShowMore } from "@/components/ui/show-more";
import { Tooltip } from "@/components/ui/tooltip";
import type { TFunc } from "@/lib/api-errors";
import type { Chip, ChipTone } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { buildMatchNav, MATCH_COLUMNS, MATCH_HEADERS, type MatchPlace, type MatchRow } from "@/lib/match-model";
import type { ParagraphIndex } from "@/lib/paragraph-model";

const TEST_ID = "assign-sheet-match";
const WIDTHS = ["64px", "auto", "115px", "150px", "auto", "104px"]; // 문서 번호는 결과 표와 같은 폭, 두 글 칸이 남는 폭을 반씩
const DIVIDED: ReadonlySet<number> = new Set([MATCH_COLUMNS.doc, MATCH_COLUMNS.state]);
const SHOW_MORE_LINES = 4; // 결과 표의 긴 칸과 같다(sheet-preview.tsx)
const SHOW_MORE_OPEN_PX = 200;
const chipOf = (tone: ChipTone): Chip => ({ tone, label: "", more: 0, inherited: null, isPending: false });

interface MatchTableProps {
  rows: readonly MatchRow[];
  /** 지금 As-is 문서의 번호 */
  documentLabel: string;
  asisIndex: ParagraphIndex;
  currentParagraphs: ReadonlySet<number>;
  /** 호버로 짚힌 As-is 문단 */
  linked: ReadonlySet<number>;
  onMoveTo: (paragraphId: number) => void;
  onShowTarget: (paragraphId: number) => void;
}

/** 제목은 굵게, 글이 이어지면 그 뒤에 - 제목뿐인 칸은 보통 글이다 */
function renderText(head: ReactNode, body: string): ReactNode {
  if (head === "" || body === "") return head === "" ? body : head;
  return <><b>{head}</b> {body}</>;
}

function LongText({ length, children }: { length: number; children: ReactNode }) {
  return length > LONG_TEXT_CHARS ? <ShowMore lines={SHOW_MORE_LINES} openMaxHeight={SHOW_MORE_OPEN_PX}>{children}</ShowMore> : children;
}

/** 할 일로 돌아온 까닭 - 보낸 곳의 To-be 문서가 지워졌거나(D25) 파일이 바뀌었다(Recheck). Tree 줄의 칩과 같은 서버 값 */
function RemovedChip({ row, t }: { row: MatchRow; t: TFunc }) {
  if (row.removal === null && row.recheck === undefined) return null;
  const chip: Chip = row.removal !== null ? { ...chipOf("targetRemoved"), removal: row.removal } : { ...chipOf("recheck"), recheck: row.recheck };
  return (
    <Tooltip label={formatChipTip(chip, t)}>
      <StatusChip chip={chip} testId={`${TEST_ID}-${row.paragraphId}-removed`} t={t} withTip={false} />
    </Tooltip>
  );
}

function PlaceState({ place, testId, t }: { place: MatchPlace; testId: string; t: TFunc }) {
  if (place.isInherited) return <span className="bsh-state" data-inherited="" data-testid={`${testId}-inherited`}>{t("assign.sheet.matchInherited")}</span>;
  if (place.state === null) return null;
  const mark = (
    <span className="bsh-state" data-state={place.state.tone} data-testid={`${testId}-state`}>
      {t(place.state.labelKey)}
      {place.state.byHuman && <UserRoundPen size={10} strokeWidth={2} role="img" aria-label={t("assign.unchanged.byHuman")} />}
    </span>
  );
  return place.state.byHuman ? <Tooltip label={t("assign.unchanged.byHuman")}>{mark}</Tooltip> : mark;
}

export function MatchTable({ rows, documentLabel, asisIndex, currentParagraphs, linked, onMoveTo, onShowTarget }: MatchTableProps) {
  const { t } = useI18n();
  const menu = useSheetMenu({ go: { onAsis: onMoveTo, onTobe: onShowTarget }, readNav: (spot) => buildMatchNav(rows, documentLabel, asisIndex, spot), testId: TEST_ID });
  if (rows.length === 0) {
    return (
      <p className="bsh-note" data-testid={`${TEST_ID}-empty`}>
        {t("assign.sheet.empty")}
      </p>
    );
  }
  return (
    <div className="sv">
      {menu.node}
      <div className="sv-frame" role="region" aria-label={t("assign.sheet.tabMatch")} tabIndex={0}>
        <table className="sv-t" data-match="" data-testid={TEST_ID} {...menu.tableProps}>
          <colgroup>
            {WIDTHS.map((width, column) => <col key={column} style={{ width }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className="sv-band" data-tone="asis" colSpan={MATCH_COLUMNS.doc}><span className="sv-band-label">{t("assign.sheet.matchAsis", { doc: documentLabel })}</span></th>
              <th className="sv-band" data-tone="tobe" colSpan={MATCH_HEADERS.length - MATCH_COLUMNS.doc}><span className="sv-band-label">{t("documents.side.tobe")}</span></th>
            </tr>
            <tr>
              {MATCH_HEADERS.map((label, column) => (
                <th key={column} className="sv-head" scope="col" data-c={column} data-divide={DIVIDED.has(column) ? "" : undefined}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const id = row.paragraphId;
              const rowTestId = row.at === 0 ? `${TEST_ID}-${id}` : `${TEST_ID}-${id}-${row.at}`;
              const span = row.places.length > 1 ? row.places.length : undefined;
              const rowProps = {
                "data-r": index,
                "data-cur": currentParagraphs.has(id) ? "" : undefined,
                "data-linked": linked.has(id) ? "" : undefined,
                "data-group-start": row.at === 0 ? "" : undefined,
                "data-hv": `g:${id}`,
                "data-lines": span,
                onClick: () => onMoveTo(id),
              };
              const renderPlace = (place: MatchPlace | undefined, at: number) => {
                const cell = (column: number) => ({
                  "data-c": column, "data-band": "tobe", "data-divide": DIVIDED.has(column) ? "" : undefined,
                  "data-part": at === 0 ? undefined : place?.isDocStart === true ? "split" : "more",
                });
                if (place === undefined) {
                  return (
                    <>
                      <td {...cell(MATCH_COLUMNS.doc)} />
                      <td {...cell(MATCH_COLUMNS.step)} />
                      <td {...cell(MATCH_COLUMNS.text)}>
                        {row.isEmpty ? <StatusChip chip={chipOf("empty")} testId={`${TEST_ID}-${id}-chip`} t={t} /> : <RemovedChip row={row} t={t} />}
                      </td>
                      <td {...cell(MATCH_COLUMNS.state)} />
                    </>
                  );
                }
                const { targetId } = place;
                const testId = `${TEST_ID}-${id}-card-${place.cardId}`; // 문서째 카드는 그 문서의 문단마다 id가 같다
                return (
                  <>
                    <td {...cell(MATCH_COLUMNS.doc)} data-id="" data-doc={place.documentId ?? undefined} data-testid={targetId === null ? `${testId}-deleted` : undefined}>
                      {place.isDocStart && place.docNo}
                    </td>
                    <td {...cell(MATCH_COLUMNS.step)}>{targetId === null ? place.step : place.step !== "" && <span className="sv-step">{place.step}</span>}</td>
                    <td
                      {...cell(MATCH_COLUMNS.text)}
                      onClick={targetId === null ? undefined : (event) => {
                        event.stopPropagation();
                        onShowTarget(targetId);
                      }}
                    >
                      {targetId !== null && (
                        <LongText length={place.title.length + place.text.length}>
                          {renderText(<button type="button" className="sv-open" data-testid={`${testId}-target-${targetId}`}>{place.title || place.step}</button>, place.text)}
                        </LongText>
                      )}
                      {at === 0 && <RemovedChip row={row} t={t} />}
                    </td>
                    <td {...cell(MATCH_COLUMNS.state)}>
                      <PlaceState place={place} testId={testId} t={t} />
                      {at === 0 && row.todos.length > 0 && (
                        <Tooltip label={formatTodoTip(row.todos, t)} align="end">
                          <i className="sv-todo" role="img" aria-label={formatTodoTip(row.todos, t)} tabIndex={0} data-todo={row.todos.join(" ")} data-testid={`${rowTestId}-todo`} />
                        </Tooltip>
                      )}
                    </td>
                  </>
                );
              };
              return (
                <Fragment key={rowTestId}>
                  <tr {...rowProps} data-testid={rowTestId}>
                    <td data-c={MATCH_COLUMNS.asisStep} rowSpan={span} data-shared={row.at > 0 ? "" : undefined}>{row.label}</td>
                    <td data-c={MATCH_COLUMNS.asisText} rowSpan={span} data-shared={row.isSameLines ? "" : undefined}>
                      {!row.isSameLines && <LongText length={row.head.length + row.body.length}>{renderText(row.head, row.body)}</LongText>}
                    </td>
                    {renderPlace(row.places[0], 0)}
                  </tr>
                  {row.places.slice(1).map((place, at) => (
                    <tr key={place.cardId} {...rowProps} data-line={at + 1} data-more="">
                      {renderPlace(place, at + 1)}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
