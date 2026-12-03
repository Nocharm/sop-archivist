// 시트 하나의 미리보기 - 서버가 지은 머리 · 행 · 흐린 칸 · 띠를 그대로 그린다(파일과 같은 모양, 띠와 흐림은 화면만).
// 시트마다 앞 500행만 실려 온다 - 더 있으면 아래에 그 수를 알린다(파일에는 모두 있다).

import type { PreviewSheet } from "@/lib/api-export";
import { isGroupStart, isSharedCell, listBandTones, toColumnPercents } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";

const WIDE_COLUMNS = 6; // 이보다 열이 많은 시트는 좁은 창에서 가로로 굴린다(9열 Restructuring · Documents)

export function SheetPreview({ sheet, testId }: { sheet: PreviewSheet; testId: string }) {
  const { t } = useI18n();
  const columnCount = sheet.headers.length;
  const percents = toColumnPercents(sheet.widths.length === columnCount ? sheet.widths : sheet.headers.map(() => 1));
  const bandTones = listBandTones(sheet.bands, columnCount);
  return (
    <div className="sv">
      <div className="sv-frame" role="region" aria-label={sheet.name} tabIndex={0} data-testid={`${testId}-sheet`}>
        <table className="sv-t" data-wide={columnCount > WIDE_COLUMNS ? "" : undefined}>
          <colgroup>
            {percents.map((percent, index) => (
              <col key={index} style={{ width: `${percent}%` }} />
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
              sheet.rows.map((row, index) => (
                <tr key={index} data-group-start={isGroupStart(sheet.rows, index) ? "" : undefined} data-testid={`${testId}-row-${index}`}>
                  {row.cells.map((text, column) => (
                    <td key={column} data-band={bandTones[column] ?? undefined} data-shared={isSharedCell(row, column) ? "" : undefined}>
                      {text}
                    </td>
                  ))}
                </tr>
              ))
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
