// "Excel 모양" 단추와 창(사용자 결정 2026-12-31, 시안 https://claude.ai/artifact/4enRp3bzJ3ynsxo1F52GHq) - 결과 표에 지금 보이는 행만, 파일에 적히는 글과 칸 폭 비율로 보인다. 보기만 한다.
// 글은 서버가 보낸 cells 그대로다 - 나뉜 칸도 파일처럼 한 칸이고 To-be 이름이 붙어 있다. 숨긴 To-be Title도 파일에는 있어 늘 보인다.
// 단추는 짧게 누르면 열어 두고(Esc · 바깥 · 닫기로 닫힘), TAP_MS 넘게 누르고 있으면 뗄 때 닫는다 - 바닥 시트의 Space와 같은 약속(lib/bottom-sheet-model.ts).
// 창의 상태는 표 밖 부품이 든다 - 열고 닫을 때 500행 표를 다시 그리지 않고, 창 안의 누르기가 표의 끌어 옮기기로 올라가지 않는다.
"use client";

import { Sheet } from "lucide-react";
import { useImperativeHandle, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";

import { Modal } from "@/components/modal";
import type { PreviewSheet } from "@/lib/api-export";
import { TAP_MS } from "@/lib/bottom-sheet-model";
import { formatColumnLetter, pickRowsInView, readFileWidths } from "@/lib/excel-look-model";
import { isGroupStart, readCellSegments } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { listRowKeys } from "@/lib/sheet-edit-model";

const NARROW_PX = 700; // 창이 이보다 좁으면 칸이 다 들어가지 않는다 - To-be 쪽부터 보인다
const FIRST_SHOWN_WHEN_NARROW = 4; // To-be Doc No.

interface ExcelLookHandle {
  open: (frame: HTMLElement) => void;
  close: () => void;
}

/** 표에서 화면에 드러난 위아래(px) - 표 틀과 그 밖의 굴림 상자가 모두 자른다 */
function readClip(frame: HTMLElement): { top: number; bottom: number } {
  const head = frame.querySelector("thead");
  let top = head?.getBoundingClientRect().bottom ?? frame.getBoundingClientRect().top;
  let bottom = window.innerHeight;
  for (let box: HTMLElement | null = frame; box !== null; box = box.parentElement) {
    if (box !== frame && getComputedStyle(box).overflowY === "visible") continue;
    const rect = box.getBoundingClientRect();
    if (box !== document.documentElement && box !== document.body) {
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
  }
  return { top, bottom };
}

function listRowBoxes(frame: HTMLElement) {
  return [...frame.querySelectorAll<HTMLElement>("tbody tr[data-r]")].map((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return { row: Number(element.dataset.r), top, bottom };
  });
}

/** To-be 띠에 둘 단추와 표 밖에 그릴 창 - sheet에 파일의 칸 폭이 없으면 둘 다 없다 */
export function useExcelLook({ sheet, isOn, testId, onOpen }: { sheet: PreviewSheet; isOn: boolean; testId: string; onOpen?: () => void }): { button: ReactNode; node: ReactNode } {
  const { t } = useI18n();
  const look = useRef<ExcelLookHandle>(null);
  const pressedAt = useRef<number | null>(null);
  if (!isOn || sheet.file_widths?.length !== sheet.headers.length || sheet.rows.length === 0) return { button: null, node: null };

  function open(button: HTMLElement) {
    const frame = button.closest<HTMLElement>(".sv-frame");
    if (frame === null) return;
    onOpen?.();
    look.current?.open(frame);
  }
  function release(event: PointerEvent<HTMLButtonElement>) {
    const at = pressedAt.current;
    pressedAt.current = null;
    if (at !== null && event.timeStamp - at >= TAP_MS) look.current?.close();
  }
  return {
    button: (
      <button
        type="button"
        className="sv-look"
        aria-haspopup="dialog"
        data-tip={t("export.look.tip")}
        data-testid={`${testId}-look`}
        // 포커스를 옮기지 않는다 - 남으면 바닥 시트의 다음 Space가 이 단추를 누른다. mousedown은 문서까지 가 쓰던 칸을 저장하고 닫는다
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          if (event.pointerType !== "mouse") event.preventDefault(); // 터치는 뗀 뒤에 mousedown을 따로 보낸다 - 막지 않으면 방금 연 창의 바깥을 누른 것이 된다
          event.currentTarget.setPointerCapture?.(event.pointerId); // 창이 단추를 덮어도 떼는 것은 단추가 받는다
          pressedAt.current = event.timeStamp;
          open(event.currentTarget);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(event) => event.preventDefault()} // 터치로 길게 누르기
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          if (event.detail === 0) open(event.currentTarget); // 글쇠로 - 마우스는 누를 때 이미 열었다
        }}
      >
        <Sheet size={12} strokeWidth={1.75} aria-hidden />
        {t("export.look.open")}
      </button>
    ),
    node: <ExcelLook ref={look} sheet={sheet} testId={`${testId}-look-window`} />,
  };
}

function ExcelLook({ ref, sheet, testId }: { ref: Ref<ExcelLookHandle>; sheet: PreviewSheet; testId: string }) {
  const { t } = useI18n();
  // 행의 열쇠로 든다 - 열어 둔 채 표를 다시 받아도 같은 행이다
  const [shown, setShown] = useState<ReadonlySet<string> | null>(null);
  const [isLanding, setLanding] = useState(true); // 열 때 저절로 온 포커스 - 글쇠로 굴리게 두되 창 전체에 테를 두르지 않는다
  const keys = listRowKeys(sheet.rows);
  useImperativeHandle(ref, () => ({
    open(frame) {
      const { top, bottom } = readClip(frame);
      setLanding(true);
      setShown(new Set(pickRowsInView(listRowBoxes(frame), top, bottom).map((row) => keys[row] ?? String(row))));
    },
    close: () => setShown(null),
  }));
  if (shown === null) return null;
  const rows = sheet.rows.map((row, index) => ({ row, index, key: keys[index] ?? String(index) })).filter(({ key }) => shown.has(key));
  const { widths, total } = readFileWidths(sheet.file_widths ?? []);
  const divide = (column: number) => (sheet.divider_cols?.includes(column) === true ? "" : undefined);
  // body에 그린다 - 바닥 시트 안에서는 떠 있는 원본 미리보기가 창을 덮는다
  return createPortal(
    <Modal title={t("export.look.open")} subtitle={<span data-testid={`${testId}-count`}>{t("export.look.rows", { n: rows.length })}</span>} size="excel" testId={testId} onClose={() => setShown(null)}>
      <div
        ref={showTargetsWhenNarrow}
        className="xl-frame"
        role="region"
        aria-label={sheet.name}
        tabIndex={0}
        data-modal-focus
        data-landing={isLanding ? "" : undefined}
        onKeyDown={(event) => {
          if (event.key === "Tab") setLanding(false);
          if (event.key === " " && event.repeat) event.preventDefault(); // Space를 누른 채 연 바닥 시트에서 왔다 - 창이 저절로 굴러 내려가지 않게
        }}
      >
        <table className="xl-t" style={{ "--xl-total": total } as CSSProperties}>
          <colgroup>
            {widths.map((width, column) => (
              <col key={column} style={{ width: `calc(${width} * var(--xl-u))` }} />
            ))}
          </colgroup>
          <thead>
            <tr className="xl-letters" aria-hidden>
              {widths.map((_, column) => (
                <th key={column} data-divide={divide(column)}>{formatColumnLetter(column)}</th>
              ))}
            </tr>
            <tr>
              {sheet.headers.map((header, column) => (
                <th key={column} scope="col" className="xl-head" data-divide={divide(column)}>{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, index, key }) => (
              <tr key={key} data-group-start={isGroupStart(sheet.rows, index) ? "" : undefined} data-testid={`${testId}-row-${index}`}>
                {row.cells.map((text, column) => (
                  <td key={column} data-divide={divide(column)} data-over-limit={row.over_limit?.includes(column) === true ? "" : undefined}>
                    {readCellSegments(row, column)?.map((segment, at) => <span key={at} className="sv-seg" data-kind={segment.kind}>{segment.text}</span>) ?? text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>,
    document.body,
  );
}

/** 좁은 창(폰)에서는 To-be 쪽부터 - 붙을 때 한 번 */
function showTargetsWhenNarrow(frame: HTMLDivElement | null) {
  if (frame === null || frame.clientWidth >= NARROW_PX) return;
  const cell = frame.querySelectorAll<HTMLElement>(".xl-head")[FIRST_SHOWN_WHEN_NARROW];
  if (cell !== undefined) frame.scrollLeft = cell.offsetLeft;
}
