// 원본 보기의 그리기 - 원본 파일 → 표지 심기 → 그리기 → 다듬기(링크 · EMF · 도형 그림 상자 · 서버 번호 · 이어 붙이기)를 문서마다 한 번, 그 뒤 도형 그림 PNG를 채운다.
// 자리(places)와 번호(numbers)는 부르는 쪽이 준다 - 서버가 As-is 줄마다 보낸 xml_path · number다(/asis 응답, 따로 묻지 않는다).
// 그린 뒤 줄이 바뀌면(As-is 손질 · 숨은 줄 보기 · 늦게 온 줄) 다시 그리지 않고 표지를 다시 짝짓고 번호만 다시 건다 - 심지 않은 자리가 생겼을 때만 다시 그린다.
// host는 React가 자식을 두지 않는 빈 div다 - 그 그림자 뿌리 안에 그린다(그리개 CSS가 앱에 닿지 않게). 같은 문서는 다시 그리지 않는다 - <Activity>로 숨겼다 다시 보여도,
// 칸 · 창을 닫아 부품이 떼어졌다 다시 붙어도(keptRenders) 그린 DOM을 그대로 옮겨 붙인다. 그려 둔 것은 판마다 따로 둔다(RenderShelf) - To-be 판이 문서를 넘겨도 As-is 판의 큰 원본을 밀어내지 않는다.
// 상태 전이는 순수 함수 reduceOriginalRender(시험). 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.2·§5.5
"use client";

import { useEffect, useEffectEvent, useMemo, useReducer, useRef, type RefObject } from "react";

import {
  applyServerNumbers,
  countUnnumbered,
  createDrawingFill,
  fillDrawingImages,
  openOriginalRoot,
  placeDrawingBoxes,
  readPartsToMark,
  releaseDrawingFill,
  renderMetafiles,
  renderOriginal,
  replaceUnrenderable,
  stripUnsafeLinks,
  type DrawingFill,
} from "@/components/original/original-render";
import { joinSheets, pinHeadRows } from "@/components/original/original-flow";
import { fitTabs } from "@/components/original/original-tabs";
import { fitLineHeights } from "@/components/original/original-type";
import { ApiError } from "@/lib/api";
import { fetchDocumentFile, fetchDrawingPng, listDrawings, type DrawingPlace } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";
import { markDrawings } from "@/lib/original-drawing-model";
import { dropUndrawnMarks } from "@/lib/original-page-model";
import { MARK_PREFIX, plantPlaceMarks, remapPlaceMarks, type OriginalPlace, type PlaceMark } from "@/lib/original-place-model";

/** none = 원본 바이트가 남지 않은 문서(404) */
export type OriginalRenderStatus = "loading" | "ready" | "none" | "error";

export interface OriginalRenderState {
  /** 문서 id - 다른 문서의 늦은 결과를 버리는 기준 */
  key: string;
  status: OriginalRenderStatus;
  marks: Map<number, PlaceMark[]>;
  /** Word가 저장해 둔 쪽 수 - 믿을 수 없으면 0(쪽 칩 · 여백 번호가 없다) */
  pageCount: number;
  /** 번호 없이 보이는 자동 번호 문단 수 */
  unnumbered: number;
  renderedDocId: number | null;
  /** 그린 횟수 - 같은 문서를 다시 그려 DOM이 새로 붙어도 따라가기가 새 그림을 알아보는 기준 */
  drawn: number;
  attempt: number;
  error: unknown;
}

export type OriginalRenderAction =
  | { type: "start"; key: string }
  | { type: "unavailable"; key: string }
  | { type: "rendered"; key: string; docId: number; marks: Map<number, PlaceMark[]>; pageCount: number; unnumbered: number }
  | { type: "marked"; key: string; marks: Map<number, PlaceMark[]>; unnumbered: number }
  | { type: "failed"; key: string; error: unknown }
  | { type: "retry"; key: string };

/** 그 문서의 상태 - 다른 문서의 것이면 처음(불러오는 중)부터 */
export function readRenderView(state: OriginalRenderState | null, key: string): OriginalRenderState {
  if (state !== null && state.key === key) return state;
  return { key, status: "loading", marks: new Map(), pageCount: 0, unnumbered: 0, renderedDocId: null, drawn: 0, attempt: 0, error: null };
}

export function reduceOriginalRender(state: OriginalRenderState, action: OriginalRenderAction): OriginalRenderState {
  if (action.type === "start") return readRenderView(state, action.key);
  if (state.key !== action.key) return state;
  switch (action.type) {
    case "unavailable":
      return { ...state, status: "none" };
    case "rendered":
      return { ...state, status: "ready", marks: action.marks, pageCount: action.pageCount, unnumbered: action.unnumbered, renderedDocId: action.docId, drawn: state.drawn + 1, error: null };
    case "marked":
      // 그려 둔 원본에 줄만 다시 짝지었다 - 그리기 전이면 버린다
      return state.status === "ready" ? { ...state, marks: action.marks, unnumbered: action.unnumbered } : state;
    case "failed":
      return { ...state, status: "error", error: action.error };
    case "retry":
      return { ...state, status: "loading", attempt: state.attempt + 1, error: null };
  }
}

// 그려 둔 원본 - 칸 · 창을 닫으면 부품이 떼어져도 다시 그리지 않는다(v1 설계 §5.2). 판(선반)마다 문서 넷까지, 오래 쓰지 않은 것부터 버린다.
// byPath = 심어 둔 표지(경로 → 표지) - 다시 붙일 때 지금 줄들과 다시 짝짓는다. drawings = 도형 그림 PNG 주소 · 받기 - 버릴 때 거둔다
type KeptRender = { styles: HTMLElement; body: HTMLElement; byPath: Map<string, PlaceMark>; pageCount: number; drawings: DrawingFill };
/** 그려 둔 원본을 두는 선반 - asis = As-is 판 · Documents 창, tobe = Preview의 To-be 판. 선반마다 몫이 따로라 한 판이 다른 판의 원본을 밀어내지 않는다 */
export type RenderShelf = "asis" | "tobe";
const KEPT_LIMIT = 4; // 선반 하나의 문서 수 - 그린 DOM은 큰 문서에서 수십 MB다. 늘리면 메모리, 줄이면 J/K로 문서를 넘나들 때 다시 그린다
const keptShelves: Record<RenderShelf, Map<string, KeptRender>> = { asis: new Map(), tobe: new Map() };

function keepRender(shelf: RenderShelf, key: string, kept: KeptRender): void {
  const renders = keptShelves[shelf];
  const old = renders.get(key);
  // 같은 문서를 다시 그렸다 - 앞 그림의 PNG 주소는 이제 쓰지 않는다
  if (old !== undefined && old.drawings !== kept.drawings) releaseDrawingFill(old.drawings);
  renders.delete(key);
  renders.set(key, kept);
  while (renders.size > KEPT_LIMIT) dropRender(shelf, renders.keys().next().value as string);
}

/** 그려 둔 원본을 버린다 - 도형 그림 PNG 받기를 끊고 blob 주소를 거둔다 */
function dropRender(shelf: RenderShelf, key: string): void {
  const renders = keptShelves[shelf];
  const kept = renders.get(key);
  if (kept !== undefined) releaseDrawingFill(kept.drawings);
  renders.delete(key);
}

/** 그 문서의 파일이 바뀌었다(고친 파일로 바꾸기 · 되돌리기 - 문서 id는 그대로다) - 두 선반에 그려 둔 옛 파일을 버려 다음에 열 때 새로 그린다 */
export function forgetOriginal(docId: number): void {
  dropRender("asis", String(docId));
  dropRender("tobe", String(docId));
}

/** 원본의 도형 흐름도 목록 - 못 받으면 빈 목록(그리개가 그리는 대로 - 도형 그림 전의 원본 보기와 같다. 원본 보기를 멈추지 않는다) */
async function loadDrawingList(docId: number): Promise<DrawingPlace[]> {
  try {
    return await listDrawings(docId);
  } catch (error) {
    console.warn("drawing list failed", { docId, error });
    return [];
  }
}

/** 보이는 동안 쓴 원본은 맨 뒤로 - 오래 보고 있는 문서가 먼저 밀려나지 않는다 */
function touchRender(shelf: RenderShelf, key: string): void {
  const kept = keptShelves[shelf].get(key);
  if (kept !== undefined) keepRender(shelf, key, kept);
}

function isMissingFile(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function useOriginalRender(
  docId: number,
  /** 원본에서 찾을 줄들(lib/original-place-model listLinePlaces) - 같은 문서면 같은 배열을 준다(useMemo) */
  places: readonly OriginalPlace[],
  /** 줄 id → 서버가 읽은 번호(lib/original-numbering-model readLineNumbers) - 짝지어진 자동 번호 문단에 보인다 */
  numbers: ReadonlyMap<number, string | null>,
  /** 그려 둔 원본을 둘 선반 - Preview의 To-be 판만 "tobe" */
  shelf: RenderShelf = "asis",
): {
  state: OriginalRenderStatus;
  host: RefObject<HTMLDivElement | null>;
  marks: Map<number, PlaceMark[]>;
  pageCount: number;
  unnumbered: number;
  renderedDocId: number | null;
  drawn: number;
  error: unknown;
  retry: () => void;
} {
  const { t } = useI18n();
  const key = String(docId);
  // 그려 둔 원본이 있으면 처음부터 보임 - 다시 열 때 쉬머가 번쩍이지 않게(표지 · 번호는 붙인 뒤 이펙트가 채운다)
  const [state, dispatch] = useReducer(reduceOriginalRender, key, (first): OriginalRenderState => {
    const kept = keptShelves[shelf].get(first);
    const fresh = readRenderView(null, first);
    return kept === undefined ? fresh : { ...fresh, status: "ready", pageCount: kept.pageCount, renderedDocId: docId };
  });
  // 문서가 바뀌면 그리는 중에 처음으로 되돌린다(이전 렌더 값으로 상태 맞추기)
  if (state.key !== key) dispatch({ type: "start", key });
  const view = readRenderView(state, key);
  const host = useRef<HTMLDivElement | null>(null);
  // 마지막으로 끝까지 그린(또는 못 보임을 확인한) 문서 · 시도 - Activity로 다시 보일 때 같은 것을 다시 그리지 않는다
  const doneRef = useRef("");
  const readEmfLabel = useEffectEvent(() => t("original.emf"));
  const readDrawingLabels = useEffectEvent(() => ({
    tag: t("original.drawing.tag"),
    tip: t("original.drawing.tip"),
    alt: t("original.drawing.alt"),
    failed: t("original.drawing.failed"),
    download: t("original.drawing.download"),
  }));
  // 줄들의 서명(자리 + 번호) - 마지막으로 짝지은 서명(appliedSigRef)과 다르면 그려 둔 원본에 표지 · 번호만 다시 건다
  const linesSig = useMemo(() => JSON.stringify([places.map((place) => [place.id, place.paths]), [...numbers]]), [places, numbers]);
  const appliedSigRef = useRef<string | null>(null);
  // 지금 host에 붙은 그림(문서 · 시도)과 그리는 중인 일 - 줄만 바뀌었을 때 다시 그리지 않으려고 둔다
  const drawnRef = useRef<{ runKey: string; body: HTMLElement; byPath: Map<string, PlaceMark> } | null>(null);
  const runRef = useRef<{ runKey: string; cancelled: boolean } | null>(null);
  const readLines = useEffectEvent(() => ({ places, sig: linesSig }));
  /** 지금 번호를 걸고 번호 없이 남은 자동 번호 문단 수를 돌려준다 */
  const applyNumbers = useEffectEvent((body: HTMLElement, marks: Map<number, PlaceMark[]>): number => {
    applyServerNumbers(body, marks, numbers);
    appliedSigRef.current = linesSig;
    return countUnnumbered(body);
  });

  useEffect(() => {
    const target = host.current;
    const runKey = `${key}#${view.attempt}`;
    if (target === null) return;
    const renders = keptShelves[shelf];
    if (doneRef.current === runKey) {
      // 그리기가 끝났다(Activity가 다시 보임 · 줄이 바뀜) - 줄이 바뀌었으면 표지를 다시 짝짓고 번호를 다시 건다
      touchRender(shelf, key);
      const drawn = drawnRef.current;
      if (drawn === null || drawn.runKey !== runKey || appliedSigRef.current === linesSig) return;
      const marks = remapPlaceMarks(drawn.byPath, places);
      if (marks !== null) {
        dispatch({ type: "marked", key, marks, unnumbered: applyNumbers(drawn.body, marks) });
        return;
      }
      // 심지 않은 자리의 줄이 생겼다(숨은 줄 보기 등) - 그려 둔 것을 버리고 처음부터 다시 그린다
      dropRender(shelf, key);
      drawnRef.current = null;
      doneRef.current = "";
      dispatch({ type: "retry", key });
      return;
    }
    const live = runRef.current;
    if (live !== null && live.runKey === runKey) {
      // 그리는 중에 줄만 바뀌었다(앞 정리가 방금 끊음) - 끊지 않고 이어 간다, 표지 · 번호는 거는 때의 줄을 읽는다
      live.cancelled = false;
      return () => {
        live.cancelled = true;
      };
    }
    const job = { runKey, cancelled: false };
    runRef.current = job;
    // 이제 host에 이 일의 뿌리가 붙는다 - 앞서 다 그린 문서는 더 이상 host에 없으니 "다 그렸음"을 지운다
    // (안 지우면 A → B(그리는 중 · 실패) → A에서 A를 다 그렸다고 보고 아무것도 하지 않아 불러오는 중에 멈춘다)
    doneRef.current = "";
    drawnRef.current = null;
    // 끊긴 일은 자리를 비운다 - 다음에 보일 때 처음부터 그린다
    const stop = () => {
      if (runRef.current === job) runRef.current = null;
    };
    // 그려 둔 원본은 바로 옮겨 붙인다(칠은 새 따라가기가 다시 한다) - 지금 줄들이 모두 심어 둔 자리일 때만
    const kept = view.attempt === 0 ? renders.get(key) : undefined;
    const keptMarks = kept === undefined ? null : remapPlaceMarks(kept.byPath, places);
    if (kept !== undefined && keptMarks === null) {
      // 그려 둔 뒤 심지 않은 자리의 줄이 생겼다 - 버리고 처음부터(쉬머를 보이며) 다시 그린다
      dropRender(shelf, key);
      stop();
      dispatch({ type: "retry", key });
      return;
    }
    if (kept !== undefined && keptMarks !== null) {
      openOriginalRoot(target, kept);
      for (const painted of kept.body.querySelectorAll(".is-ov-picked, .is-ov-soft")) painted.classList.remove("is-ov-picked", "is-ov-soft");
      const unnumbered = applyNumbers(kept.body, keptMarks);
      drawnRef.current = { runKey, body: kept.body, byPath: kept.byPath };
      keepRender(shelf, key, kept);
      stop();
      doneRef.current = runKey;
      dispatch({ type: "rendered", key, docId, marks: keptMarks, pageCount: kept.pageCount, unnumbered });
      return;
    }
    const run = async () => {
      const { styles, body } = openOriginalRoot(target);
      const [{ blob: file }, drawings] = await Promise.all([fetchDocumentFile(docId), loadDrawingList(docId)]);
      if (job.cancelled) return stop();
      const first = readLines();
      const parts = await readPartsToMark(file, first.places, drawings.map((drawing) => drawing.xml_path));
      if (job.cancelled) return stop();
      const planted = plantPlaceMarks(parts, first.places);
      // 줄 표지를 심은 뒤에 - 줄 표지는 원래 글의 문단 차례로 끼우고, 도형 표지는 run을 나눈다
      const marked = drawings.length === 0 ? planted.parts : markDrawings(planted.parts, drawings).parts;
      const plan = await renderOriginal(file, marked, body, styles);
      if (job.cancelled) return stop();
      stripUnsafeLinks(body);
      await renderMetafiles(body);
      if (job.cancelled) return stop();
      replaceUnrenderable(body, readEmfLabel());
      // 이어 붙이기 전에 그림 크기를 박는다 - PNG는 다 그린 뒤에 채운다
      const hasDrawings = placeDrawingBoxes(body, drawings).length > 0;
      // 그리는 사이 줄이 바뀌었으면 지금 줄로 다시 짝짓는다 - 심지 않은 자리가 생겼으면 처음부터 다시 그린다
      const latest = readLines();
      const planned = latest.sig === first.sig ? planted.marks : remapPlaceMarks(planted.byPath, latest.places);
      if (planned === null) {
        stop();
        dispatch({ type: "retry", key });
        return;
      }
      // 이어 붙이기 전에 - 머리말 · 꼬리말의 사본이 번호를 함께 가져간다
      const unnumbered = applyNumbers(body, planned);
      fitLineHeights(body);
      joinSheets(body, plan);
      pinHeadRows(body);
      fitTabs(body);
      const pageCount = plan.pages;
      const byPath = dropUndrawnMarks(planted.byPath, new Set([...body.querySelectorAll(`[id^="${MARK_PREFIX}"]`)].map((el) => el.id)));
      const marks = remapPlaceMarks(byPath, latest.places) ?? planned;
      const fill = createDrawingFill();
      keepRender(shelf, key, { styles, body, byPath, pageCount, drawings: fill });
      drawnRef.current = { runKey, body, byPath };
      stop();
      doneRef.current = runKey;
      dispatch({ type: "rendered", key, docId, marks, pageCount, unnumbered });
      // 그린 원본(선반)에 딸린 일 - 부품이 떼어져도 이어 채우고, 선반에서 버리면(dropRender) 끊긴다
      // 기다리지 않는다 - 여기서 난 오류가 다 그린 원본을 "못 그림"으로 돌리지 않게(그림마다 실패는 상자가 알린다)
      if (hasDrawings) {
        fillDrawingImages(body, (drawingKey, signal) => fetchDrawingPng(docId, drawingKey, signal), fill, readDrawingLabels()).catch((error: unknown) => {
          console.warn("drawing fill failed", { docId, error });
        });
      }
    };
    run().catch((error: unknown) => {
      stop();
      if (job.cancelled) return;
      if (isMissingFile(error)) {
        doneRef.current = runKey;
        dispatch({ type: "unavailable", key });
      } else dispatch({ type: "failed", key, error });
    });
    return () => {
      job.cancelled = true;
    };
  }, [docId, key, view.attempt, linesSig, places, shelf]);

  return {
    state: view.status,
    host,
    marks: view.marks,
    pageCount: view.pageCount,
    unnumbered: view.unnumbered,
    renderedDocId: view.renderedDocId,
    drawn: view.drawn,
    error: view.error,
    retry: () => dispatch({ type: "retry", key }),
  };
}
