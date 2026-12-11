// 시트 하나의 미리보기 - 서버가 지은 머리 · 행 · 흐린 칸 · 띠를 그대로 그린다(파일과 같은 모양, 띠와 흐림은 화면만).
// 시트마다 앞 500행만 실려 온다 - 더 있으면 아래에 그 수를 알린다(파일에는 모두 있다). 배정 화면 바닥 시트(Result preview)도 이 표를 쓴다 - 고른 묶음의 행만 진하게(currentGroups),
// 호버 연결이 짚은 묶음의 행은 점선 테(linkedGroups), 그때만 행이 `data-hv`로 짚힌다(Export 화면에는 없다).
// 서식 있는 칸(Change summary - row.segments)은 서버가 계산한 조각을 파일과 같은 색으로 그린다: 빠진 글 빨강 취소선 · 더한 글 초록 · 같은 글 그대로(화면은 계산하지 않는다, G15).

import type { PreviewSheet } from "@/lib/api-export";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { buildColumnWidths, ID_COLUMN_KEYS, isGroupStart, isSharedCell, listBandTones, readCellIndent, readCellSegments } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";

const WIDE_COLUMNS = 6; // 이보다 열이 많은 시트는 좁은 창에서 가로로 굴린다(9열 Restructuring · Documents)
const CELL_PAD_PX = 5; // 칸 왼쪽 여백 - styles/sheet.css의 .sv-t td padding과 같은 값
// 열 열쇠마다 최소 폭(px) - 문서 번호 칸은 11px 글꼴로 16자 + 좌우 여백 10px(Q8), Ver.는 머리 글 "Ver."가 한 줄에 들 만큼. 늘리면 Simple Description 칸이 그만큼 준다
const COLUMN_MIN_PX: Readonly<Record<string, number>> = { sop_no: 115, doc_no: 115, version: 34 };
const INDENT_STEP_PX = 12; // 들여쓰기 한 단계(문단 시트의 Text 칸) - 파일의 맞춤 indent와 같은 단계 수

interface SheetPreviewProps {
  sheet: PreviewSheet;
  testId: string;
  /** 진하게 칠할 행의 As-is 묶음(meta.paragraph_id) - 배정 화면의 고른 묶음 */
  currentGroups?: ReadonlySet<number>;
  /** 호버로 짚힌 묶음(배정 화면) - 주면 행이 짚기 자리(data-hv)가 되고, 든 묶음의 행을 칠한다 */
  linkedGroups?: ReadonlySet<number>;
  /** As-is가 없는 행("-")의 To-be 문단 열기 - 주면 그 행의 첫 글 칸이 단추가 된다 */
  onOpenTobe?: (paragraphId: number) => void;
}

export function SheetPreview({ sheet, testId, currentGroups, linkedGroups, onOpenTobe }: SheetPreviewProps) {
  const { t } = useI18n();
  const columnCount = sheet.headers.length;
  const widths = buildColumnWidths(sheet.widths.length === columnCount ? sheet.widths : sheet.headers.map(() => 1), sheet.column_keys, COLUMN_MIN_PX);
  const idColumns = sheet.column_keys?.map((key) => ID_COLUMN_KEYS.has(key)) ?? [];
  const bandTones = listBandTones(sheet.bands, columnCount);
  const tip = useDelegatedTip(); // 말줄임된 문서 번호 · To-be 열기 단추의 설명
  return (
    <div className="sv" {...tip.handlers}>
      {tip.node}
      <div className="sv-frame" role="region" aria-label={sheet.name} tabIndex={0} data-testid={`${testId}-sheet`}>
        <table className="sv-t" data-wide={columnCount > WIDE_COLUMNS ? "" : undefined}>
          <colgroup>
            {widths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            {sheet.bands.length > 0 && (
              <tr>
                {sheet.bands.map((band) => (
                  <th key={band.label} colSpan={band.span} className="sv-band" data-tone={band.tone}>
                    {band.label}
                  </th>
                ))}
              </tr>
            )}
            <tr data-testid={`${testId}-headers`}>
              {sheet.headers.map((header, index) => (
                <th key={index} className="sv-head" scope="col">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.length === 0 ? (
              <tr>
                <td colSpan={Math.max(columnCount, 1)} className="sv-empty" data-testid={`${testId}-no-rows`}>
                  {t("export.preview.noRows")}
                </td>
              </tr>
            ) : (
              sheet.rows.map((row, index) => {
                const paragraphId = row.meta?.paragraph_id ?? null; // To-be에만 있는 행은 As-is 묶음이 없다
                const tobeId = onOpenTobe === undefined ? null : (row.meta?.tobe_paragraph_id ?? null);
                const openColumn = tobeId === null ? -1 : row.cells.findIndex((text) => text !== "" && text !== "-");
                return (
                <tr
                  key={index}
                  data-group-start={isGroupStart(sheet.rows, index) ? "" : undefined}
                  data-cur={paragraphId !== null && currentGroups?.has(paragraphId) ? "" : undefined}
                  data-linked={paragraphId !== null && linkedGroups?.has(paragraphId) ? "" : undefined}
                  data-hv={paragraphId !== null && linkedGroups !== undefined ? `g:${paragraphId}` : undefined}
                  data-testid={`${testId}-row-${index}`}
                >
                  {row.cells.map((text, column) => {
                    const segments = readCellSegments(row, column);
                    const indent = readCellIndent(row, column);
                    return (
                      <td
                        key={column}
                        data-band={bandTones[column] ?? undefined}
                        data-shared={isSharedCell(row, column) ? "" : undefined}
                        data-rich={segments === null ? undefined : ""}
                        data-id={idColumns[column] === true ? "" : undefined}
                        data-tip={idColumns[column] === true && text !== "" ? text : undefined}
                        data-tip-clip={idColumns[column] === true ? "" : undefined}
                        style={indent > 0 ? { paddingLeft: CELL_PAD_PX + indent * INDENT_STEP_PX } : undefined}
                      >
                        {tobeId !== null && column === openColumn ? (
                          <button type="button" className="sv-open" data-tip={t("export.preview.openTobe")} data-testid={`${testId}-row-${index}-open`} onClick={() => onOpenTobe?.(tobeId)}>
                            {text}
                          </button>
                        ) : segments === null
                          ? text
                          : segments.map((segment, at) => (
                              <span key={at} className="sv-seg" data-kind={segment.kind}>
                                {segment.text}
                              </span>
                            ))}
                      </td>
                    );
                  })}
                </tr>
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
  );
}
