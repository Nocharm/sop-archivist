// 원본 보기 - 원본 DOCX를 회색 책상 위 종이에 쪽 없이 이어 그리고(사용자 결정 2026-12-30) 고른 As-is 줄들의 문단(칸)을 칠해 따라간다(읽기만).
// Assign Preview의 As-is 판(components/assign/original-pane.tsx) · To-be 판(components/assign/tobe-preview-pane.tsx)과 Documents의 원본 창(components/documents/original-modal.tsx)이
// 함께 쓴다 - 창은 따라가지 않는다(follow 없음). To-be 판은 진한 칠(보낸 곳)과 옅은 칠(softIds)을 함께 하고 굴려 갈 마디(leadId)를 따로 준다(U7).
// 그리기는 lib/use-original-render.ts(그림자 뿌리 안), 칠 · 굴림 · 배율 · 지금 자리(쪽 칩 · 머리말 아이콘)는 lib/use-original-follow.ts, 호버 연결(짚기 자리 · 짚힌 문단 칠)은 lib/use-original-links.ts - 이 파일에는 이펙트가 없다.
// 종이 안 도형 흐름도의 꼬리표 설명(data-tip)과 실패 상자의 원본 받기는 그림자 뿌리 안이라 이 판이 맡는다 - 맡겨 두는 툴팁 · 누르기 위임(composedPath).
// 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.2~5.5 (D7~D10), v2는 docs/architecture/frontend.md 3절 "원본 보기"
"use client";

import { Download, RefreshCw } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { OriginalBands } from "@/components/original/original-bands";
import { isDrawingDownloadClick } from "@/components/original/original-render";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { fetchDocumentFile } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";
import { isFollowMissed, pickFollowTarget } from "@/lib/original-page-model";
import type { OriginalPlace } from "@/lib/original-place-model";
import { saveBlob } from "@/lib/save-file";
import { useOriginalFollow } from "@/lib/use-original-follow";
import { isShowHiddenClick, useOriginalLinks } from "@/lib/use-original-links";
import { useOriginalRender, type RenderShelf } from "@/lib/use-original-render";

/** 따라가기 - 원본에서 찾을 줄들과 그 번호, 고른 줄들. 값은 모두 서버가 줄마다 보낸 것(/asis)이다 */
export interface OriginalFollow {
  /** 이 문서의 줄 자리(lib/original-place-model listLinePlaces) - 문서가 같으면 같은 배열(useMemo) */
  places: readonly OriginalPlace[];
  /** 줄 id → 서버가 읽은 번호(lib/original-numbering-model readLineNumbers) - 원본의 자동 번호는 그리개가 세지 않고 이 값을 짝지어진 문단에 보인다 */
  numbers: ReadonlyMap<number, string | null>;
  /** 고른 줄들 - 모두 칠하고 첫 줄의 문단으로 간다(leadId가 있으면 진하게 칠하기만) */
  pickedIds: readonly number[];
  /** 옅게 칠할 자리들(To-be 판의 가리킨 추천 · 고른 섹션) - 진한 칠과 같은 문단이면 진한 쪽만 */
  softIds?: readonly number[];
  /** 굴려 갈 자리(To-be 판이 짚은 섹션 · 그림 · 표 줄을 눌러 짚은 자리) - 주면 그 자리로 가고, 원본에서 못 찾으면 문서 맨 위로 간다 */
  leadId?: number;
  /** 짚기를 다시 누른 수(lib/preview-jump-model) - 바뀌면 같은 자리여도 다시 굴려 간다 */
  nonce?: number;
  /** 글쇠를 꾹 누른 반복 중 - 움직임 없이 바로 간다 */
  repeating: boolean;
}

export interface HiddenSpot {
  lineId: number;
  onShow: () => void;
}

export interface OriginalViewProps {
  docId: number;
  /** 없으면 원본만 보인다(칠 · 따라가기 · 번호 없음 - Documents의 창) */
  follow?: OriginalFollow;
  /** 호버로 짚힌 줄들(배정 화면) - 주면 문단이 짚기 자리가 되고 그 줄들의 문단을 점선 테로 칠한다 */
  linked?: readonly number[];
  /** 종이에서 누른 숨은 줄(배정 화면) - 그 문단에 점선 상자와 "Hidden · Show"를 세운다. Show를 누르면 onShow */
  hiddenSpot?: HiddenSpot | null;
  /** 판 머리(Preview의 30px 머리) - 원본에서 자리를 못 찾았는지를 받아 그 자리에 흐린 표시를 한다. 주면 칸 위 알림 줄은 없다 */
  renderHead?: (state: { isMissed: boolean }) => ReactNode;
  /** 그려 둔 원본을 둘 선반(lib/use-original-render RenderShelf) - Preview의 To-be 판만 "tobe" */
  shelf?: RenderShelf;
  testId: string;
}

const NO_PLACES: readonly OriginalPlace[] = [];
const NO_NUMBERS: ReadonlyMap<number, string | null> = new Map();
const NO_IDS: readonly number[] = [];

/** 그리는 동안의 종이 한 장 - 제목 막대 · 글줄 폭(%), 0은 문단 사이 빈 줄, "table"은 표 자리. 종이 폭에 맞춰 줄도 함께 커진다(styles .ov-sk) */
const SKELETON_ROWS: readonly (number | "table")[] = [0, 92, 97, 64, 0, 95, 88, 96, 41, 0, "table", 0, 90, 97, 72];

function PaperSkeleton() {
  return (
    <div className="ov-sk" aria-hidden>
      <span className="sk ov-sk-title" />
      {SKELETON_ROWS.map((row, at) => (row === 0 ? <i key={at} /> : row === "table" ? <span key={at} className="sk ov-sk-table" /> : <span key={at} className="sk" style={{ width: `${row * 0.78}cqi` }} />))}
    </div>
  );
}

export function OriginalView({ docId, follow, linked, hiddenSpot = null, renderHead, shelf = "asis", testId }: OriginalViewProps) {
  const { t } = useI18n();
  const { state, host, marks, pageCount, unnumbered, renderedDocId, drawn, retry } = useOriginalRender(docId, follow?.places ?? NO_PLACES, follow?.numbers ?? NO_NUMBERS, shelf);
  const scroller = useRef<HTMLDivElement | null>(null);
  const tip = useDelegatedTip();
  const target = pickFollowTarget({ renderedDocId, docId, pickedIds: follow?.pickedIds ?? NO_IDS, marks, softIds: follow?.softIds, leadId: follow?.leadId, nonce: follow?.nonce });
  const { page, bands } = useOriginalFollow({ host, scroller, target, repeating: follow?.repeating ?? false, renderedDocId, drawn });
  useOriginalLinks({ host, marks, renderedDocId, drawn, linkedIds: linked, hidden: hiddenSpot === null ? null : { lineId: hiddenSpot.lineId, label: t("original.hidden"), showLabel: t("original.hidden.show") } });
  const isBusy = state === "loading";
  const isReady = state === "ready";
  const isMissed = isReady && isFollowMissed(target);
  // 줄 없이 원본만 보는 창은 자동 번호를 걸 값이 없다 - 번호가 빠진 문단이 있으면 알린다
  const isNumberless = isReady && follow === undefined && unnumbered > 0;

  async function handleDownload() {
    try {
      const { blob, fileName } = await fetchDocumentFile(docId);
      saveBlob(blob, fileName ?? `document-${docId}.docx`);
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
    }
  }

  return (
    <>
      {renderHead?.({ isMissed })}
      <div
        className="ov"
        data-testid={testId}
        data-state={state}
        data-picked={target === null ? undefined : target.marks.filter((mark) => mark.id !== "").length}
        data-soft={target?.soft?.filter((mark) => mark.id !== "").length}
        data-missed={isMissed ? "" : undefined}
        {...tip.handlers}
        onClick={(event) => {
          if (isDrawingDownloadClick(event.nativeEvent)) void handleDownload();
          else if (isShowHiddenClick(event.nativeEvent)) hiddenSpot?.onShow();
        }}
      >
        {isMissed && renderHead === undefined && (
          <p className="ov-note" data-testid={`${testId}-missed`}>
            {t("original.missed")}
          </p>
        )}
        {isNumberless && (
          <p className="ov-note" data-testid={`${testId}-numberless`}>
            {t("original.noNumbers")}
          </p>
        )}
        {isReady && <OriginalBands host={host} bands={bands} page={page} total={pageCount} testId={testId} />}
        {/* host는 상태와 상관없이 늘 둔다 - 그리기 훅이 이 자리에 그림자 뿌리를 연다 */}
        <div ref={scroller} className="ov-scroll" hidden={!isBusy && !isReady}>
          <div ref={host} className="ov-host" data-busy={isBusy ? "" : undefined} data-ready={isReady ? "" : undefined} />
        </div>
        {isBusy && (
          <div className="ov-shimmer" role="status" aria-label={t("original.loading")} data-testid={`${testId}-loading`}>
            <PaperSkeleton />
            <PaperSkeleton />
          </div>
        )}
        {isReady && pageCount > 0 && (
          <span key={page} className="ov-chip" data-testid={`${testId}-page-chip`}>
            {t("original.pageChip", { page, total: pageCount })}
          </span>
        )}
        {state === "none" && (
          <div className="ov-empty" data-testid={`${testId}-none`}>
            {t("original.none")}
          </div>
        )}
        {state === "error" && (
          <div className="ov-empty" role="alert" data-testid={`${testId}-error`}>
            {t("original.failed")}
            <div className="ov-empty-actions">
              <button type="button" className="btn" data-testid={`${testId}-retry`} onClick={retry}>
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                {t("common.retry")}
              </button>
              <button type="button" className="btn" data-testid={`${testId}-download`} onClick={() => void handleDownload()}>
                <Download size={14} strokeWidth={1.5} aria-hidden />
                {t("original.download")}
              </button>
            </div>
          </div>
        )}
        {tip.node}
      </div>
    </>
  );
}
