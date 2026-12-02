// 원본 보기의 그리기 - 자리 조회 → 원본 파일 → 표지 심기 → 그리기 → 다듬기(링크 · EMF · 서버 번호 · 쪽 나누기)를 문서마다 한 번.
// 자동 번호는 Assign 번호 칸과 같은 서버 값(numbers)을 짝지어진 문단에 건다 - 그려 둔 원본을 다시 붙일 때와 값이 바뀔 때(열어 둔 채 고침 ·
// 늦게 온 New 보기) 번호만 다시 건다. 값의 서명이 deps에 있어도 다시 그리지 않는다 - 그리는 중이면 그리기를 이어 가고, 끝났으면 번호만.
// host는 React가 자식을 두지 않는 빈 div다 - 그 그림자 뿌리 안에 그린다(그리개 CSS가 앱에 닿지 않게). 같은 문서는 다시 그리지 않는다 - <Activity>로 숨겼다 다시 보여도,
// 시트를 닫아 부품이 떼어졌다 다시 붙어도(keptRenders, 자리 조회가 같을 때) 그린 DOM을 그대로 옮겨 붙인다.
// 상태 전이는 순수 함수 reduceOriginalRender(시험). 설계 2026-11-27-original-view(docs/architecture/decisions.md) §5.2·§5.5
"use client";

import { useEffect, useEffectEvent, useMemo, useReducer, useRef, type RefObject } from "react";

import { applyServerNumbers, openOriginalRoot, paginateRendered, readPartsToMark, renderMetafiles, renderOriginal, replaceUnrenderable, stripUnsafeLinks } from "@/components/assign/original-render";
import { fetchOriginalPlaces } from "@/lib/api-sop";
import { downloadDocumentFile } from "@/lib/api-manage";
import { useI18n } from "@/lib/i18n";
import { plantPlaceMarks, type PlaceMark } from "@/lib/original-place-model";

export type OriginalRenderStatus = "loading" | "ready" | "pdf" | "none" | "error";

export interface OriginalRenderState {
  /** `${bundleId}:${docId}` - 다른 문서의 늦은 결과를 버리는 기준 */
  key: string;
  status: OriginalRenderStatus;
  marks: Map<number, PlaceMark[]>;
  pageCount: number;
  renderedDocId: number | null;
  attempt: number;
  error: unknown;
}

export type OriginalRenderAction =
  | { type: "start"; key: string }
  | { type: "unavailable"; key: string; format: "pdf" | "none" }
  | { type: "rendered"; key: string; docId: number; marks: Map<number, PlaceMark[]>; pageCount: number }
  | { type: "failed"; key: string; error: unknown }
  | { type: "retry"; key: string };

/** 그 문서의 상태 - 다른 문서의 것이면 처음(불러오는 중)부터 */
export function readRenderView(state: OriginalRenderState | null, key: string): OriginalRenderState {
  if (state !== null && state.key === key) return state;
  return { key, status: "loading", marks: new Map(), pageCount: 0, renderedDocId: null, attempt: 0, error: null };
}

export function reduceOriginalRender(state: OriginalRenderState, action: OriginalRenderAction): OriginalRenderState {
  if (action.type === "start") return readRenderView(state, action.key);
  if (state.key !== action.key) return state;
  switch (action.type) {
    case "unavailable":
      return { ...state, status: action.format };
    case "rendered":
      return { ...state, status: "ready", marks: action.marks, pageCount: action.pageCount, renderedDocId: action.docId, error: null };
    case "failed":
      return { ...state, status: "error", error: action.error };
    case "retry":
      return { ...state, status: "loading", attempt: state.attempt + 1, error: null };
  }
}

// 그려 둔 원본 - 시트를 닫으면 부품이 떼어져도 문서가 바뀔 때까지 다시 그리지 않는다(설계 §5.2). 문서 넷까지, 오래된 것부터 버린다
type KeptRender = { styles: HTMLElement; body: HTMLElement; marks: Map<number, PlaceMark[]>; pageCount: number; placesSig: string };
const KEPT_LIMIT = 4;
const keptRenders = new Map<string, KeptRender>();

function keepRender(key: string, kept: KeptRender): void {
  keptRenders.delete(key);
  keptRenders.set(key, kept);
  while (keptRenders.size > KEPT_LIMIT) keptRenders.delete(keptRenders.keys().next().value as string);
}

export function useOriginalRender(
  bundleId: number,
  docId: number,
  /** Unit id → Assign 번호 칸 값(문서 보기 units[].number.value) - 짝지어진 자동 번호 문단에 보인다 */
  numbers: ReadonlyMap<number, string | null>,
): {
  state: OriginalRenderStatus;
  host: RefObject<HTMLDivElement | null>;
  marks: Map<number, PlaceMark[]>;
  pageCount: number;
  renderedDocId: number | null;
  error: unknown;
  retry: () => void;
} {
  const { t } = useI18n();
  const key = `${bundleId}:${docId}`;
  // 그려 둔 원본이 있으면 처음부터 보임 - 시트를 다시 열 때 쉬머가 번쩍이지 않게
  const [state, dispatch] = useReducer(reduceOriginalRender, key, (first): OriginalRenderState => {
    const kept = keptRenders.get(first);
    const fresh = readRenderView(null, first);
    return kept === undefined ? fresh : { ...fresh, status: "ready", marks: kept.marks, pageCount: kept.pageCount, renderedDocId: docId };
  });
  // 문서가 바뀌면 그리는 중에 처음으로 되돌린다(이전 렌더 값으로 상태 맞추기)
  if (state.key !== key) dispatch({ type: "start", key });
  const view = readRenderView(state, key);
  const host = useRef<HTMLDivElement | null>(null);
  // 마지막으로 끝까지 그린(또는 못 보임을 확인한) 문서 · 시도 - Activity로 다시 보일 때 같은 것을 다시 그리지 않는다
  const doneRef = useRef("");
  const readEmfLabel = useEffectEvent(() => t("assign.original.emf"));
  // 번호 칸 값의 서명 - 마지막으로 건 서명(appliedSigRef)과 다르면 그려 둔 원본에 번호만 다시 건다
  const numbersSig = useMemo(() => JSON.stringify([...numbers]), [numbers]);
  const appliedSigRef = useRef<string | null>(null);
  // 지금 host에 붙은 그림(문서 · 시도)과 그리는 중인 일 - 번호만 바뀌었을 때 다시 그리지 않으려고 둔다
  const drawnRef = useRef<{ runKey: string; body: HTMLElement; marks: Map<number, PlaceMark[]> } | null>(null);
  const runRef = useRef<{ runKey: string; cancelled: boolean } | null>(null);
  const applyNumbers = useEffectEvent((body: HTMLElement, marks: Map<number, PlaceMark[]>) => {
    applyServerNumbers(body, marks, numbers);
    appliedSigRef.current = numbersSig;
  });

  useEffect(() => {
    const target = host.current;
    const runKey = `${key}#${view.attempt}`;
    if (target === null) return;
    if (doneRef.current === runKey) {
      // 그리기가 끝났다(탭을 오가 Activity가 다시 보임 · 번호 칸 값이 바뀜) - 값이 바뀌었으면 번호만 다시 건다
      const drawn = drawnRef.current;
      if (drawn !== null && drawn.runKey === runKey && appliedSigRef.current !== numbersSig) applyNumbers(drawn.body, drawn.marks);
      return;
    }
    const live = runRef.current;
    if (live !== null && live.runKey === runKey) {
      // 그리는 중에 번호 칸 값만 바뀌었다(앞 정리가 방금 끊음) - 끊지 않고 이어 간다, 번호는 거는 때의 값을 읽는다
      live.cancelled = false;
      return () => {
        live.cancelled = true;
      };
    }
    const job = { runKey, cancelled: false };
    runRef.current = job;
    // 끊긴 일은 자리를 비운다 - 다음에 보일 때 처음부터 그린다
    const stop = () => {
      if (runRef.current === job) runRef.current = null;
    };
    // 그려 둔 원본은 바로 옮겨 붙이고(칠은 새 따라가기가 다시 한다), 자리 조회가 같은지는 뒤에서 본다
    const kept = view.attempt === 0 ? keptRenders.get(key) : undefined;
    if (kept !== undefined) {
      openOriginalRoot(target, kept);
      for (const painted of kept.body.querySelectorAll(".is-ov-picked")) painted.classList.remove("is-ov-picked");
      applyNumbers(kept.body, kept.marks);
      drawnRef.current = { runKey, body: kept.body, marks: kept.marks };
      keepRender(key, kept);
      dispatch({ type: "rendered", key, docId, marks: kept.marks, pageCount: kept.pageCount });
    }
    const run = async () => {
      const places = await fetchOriginalPlaces(bundleId, docId);
      if (job.cancelled) return stop();
      if (places.file_format !== "docx") {
        stop();
        doneRef.current = runKey;
        dispatch({ type: "unavailable", key, format: places.file_format });
        return;
      }
      // 자리 조회는 가볍다 - 쪼개기 · 합치기로 Unit이 바뀌었으면 그려 둔 것을 버리고 다시 그린다
      const placesSig = JSON.stringify(places.places);
      if (kept !== undefined && kept.placesSig === placesSig) {
        stop();
        doneRef.current = runKey;
        return;
      }
      const { styles, body } = openOriginalRoot(target);
      const file = await downloadDocumentFile(bundleId, docId);
      const parts = await readPartsToMark(file, places.places);
      if (job.cancelled) return stop();
      const planted = plantPlaceMarks(parts, places.places);
      await renderOriginal(file, planted.parts, body, styles);
      if (job.cancelled) return stop();
      stripUnsafeLinks(body);
      await renderMetafiles(body);
      if (job.cancelled) return stop();
      replaceUnrenderable(body, readEmfLabel());
      // 쪽 나누기 전에 - 번호 글자 폭도 종이 높이 셈에 들고, 복제한 머리말 · 꼬리말이 번호를 함께 가져간다
      applyNumbers(body, planted.marks);
      const pageCount = paginateRendered(body);
      keepRender(key, { styles, body, marks: planted.marks, pageCount, placesSig });
      drawnRef.current = { runKey, body, marks: planted.marks };
      stop();
      doneRef.current = runKey;
      dispatch({ type: "rendered", key, docId, marks: planted.marks, pageCount });
    };
    run().catch((error: unknown) => {
      stop();
      if (!job.cancelled) dispatch({ type: "failed", key, error });
    });
    return () => {
      job.cancelled = true;
    };
  }, [bundleId, docId, key, view.attempt, numbersSig]);

  return {
    state: view.status,
    host,
    marks: view.marks,
    pageCount: view.pageCount,
    renderedDocId: view.renderedDocId,
    error: view.error,
    retry: () => dispatch({ type: "retry", key }),
  };
}
