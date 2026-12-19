// 배정 화면의 To-be 문단 추천 - 고른 문단이 든 100개 덩이(보이는 목록 차례)를 한 번에 묻고, 덩이 안에서 움직이면 다시 묻지 않는다.
// 매핑이 바뀌면(revision) 앞 문단 가산이 달라지니 다시 묻는다 - 다시 묻는 동안에는 앞의 후보가 흐리게 보이고(깜박이지 않게) isLoading이 참이다.
// AI 보조 순위(N12)가 pending이면 상단 바 AI 작업 목록(use-ai-jobs)의 이 묶음 지문이 바뀔 때(작업이 끝날 때)마다 다시 묻는다 - 새 타이머를 두지 않는다(N12-R6).
// AI 순위가 도착해도 사람이 이미 보낸 문단의 후보는 바꿔 그리지 않는다(keepShownCandidates, N12-R11).
// 받아 둔 옛 답(ai_stale)을 보이는 고른 문단도 AI 순위가 끝나 다시 받을 때 바꿔 그리지 않는다(keepStaleFocusItem, 사용자 결정 2026-12-19) - 그래서 문단마다의
// 값(후보 · Deleted? · 모델)은 받은 답(data)이 아니라 보일 답(view)에서 읽는다.
// 덩이 안에서 커서를 옮기면 다시 묻지 않지만(목록이 흐려지지 않게), AI 순위가 아직 없는 고른 문단은 그 하나만 따로 물어 AI 작업을
// 앞 순위로 올린다(서버가 미리 돌리기 작업의 순위를 올리거나 사람 순위로 쌓고, 앞서 올린 내 다른 작업은 내린다). 고른 문단에
// FOCUS_TELL_DELAY_MS 머문 뒤에만 알린다 - 문단을 훑으며 지나갈 때마다 요청 · 순위 올리기가 쌓이지 않게(사용자 결정 2026-12-14).
// 저장 · 거름으로 열쇠가 바뀌어 다시 받는 동안은 isRefreshing이다 - 앞 답의 목록을 보였다가 AI 순위로 바꿔 그리지 않게 화면이 기다린다(사용자 보고 2026-12-16).
// 추천은 읽기만 한다. 받지 못해도 화면은 나무에서 고르는 길로 돈다(AI 없이 · 추천 없이 도는 화면, G16).
"use client";

import { useEffect, useRef, useState } from "react";

import { getRecommendations, type RecommendCandidate, type Recommendations } from "./api-assign";
import { keepShownCandidates } from "./assign-model";
import { keepStaleFocusItem, shouldTellFocus } from "./suggest-model";
import { pokeAiJobs, useAiBundleSignature } from "./use-ai-jobs";
import { useDelayedFlag } from "./use-delayed-flag";
import { useLoaded } from "./use-loaded";

const CACHE_PAGES = 4; // 덩이 사이를 오갈 때 다시 받지 않게 남기는 응답 수
export const FOCUS_TELL_DELAY_MS = 500; // 고른 문단의 AI 순위를 올리기 전에 머무는 시간(ms) - 짧으면 훑기에도 요청이 쌓이고, 길면 고른 문단의 AI 순위가 그만큼 늦게 앞에 선다

export type AiRankState = Recommendations["ai"]["state"];

export interface RecommendationsState {
  /** 문단 id → 후보(위 셋까지, 차례가 순위) - 아직 받지 못한 문단은 없다 */
  byParagraph: ReadonlyMap<number, readonly RecommendCandidate[]>;
  /** AI가 삭제될 듯하다고 한 문단 - Deleted? 칩(사람이 눌러야 삭제) */
  deletedHints: ReadonlySet<number>;
  /** 서버가 AI 순위 작업이 대기 · 실행 중이라고 한 문단(items[].ai_pending) - 기다림 판정은 suggest-model.isAiRankWaiting */
  aiPendingParagraphs: ReadonlySet<number>;
  /** 문단 id → AI 순위 · Deleted?를 낸 모델(items[].ai_model) - AI가 보탠 것이 없는 문단은 없다 */
  aiModels: ReadonlyMap<number, string>;
  /** 문단 id → 먼저 불렀지만 답하지 못해 넘긴 모델(items[].ai_switched_from) - 넘기지 않은 문단은 없다 */
  aiSwitched: ReadonlyMap<number, string>;
  /** AI 보조 순위의 상태 - 꺼져 있거나 아직 받지 못했으면 off */
  aiState: AiRankState;
  /** 받기가 실패했다(이전 후보는 남는다) */
  failed: boolean;
  /** 지금 열쇠(덩이 · 거름 · revision)의 답을 아직 받지 못했다 - 보이는 후보는 앞 열쇠의 것이라 흐리게 두고 글쇠로 보내지 않는다 */
  isLoading: boolean;
  /** 열쇠(덩이 · 거름 · revision)가 바뀌어 다시 받는 중이고 보이는 것은 앞 열쇠의 답이다 - AI 순위가 끝나 같은 열쇠로 다시 묻는 것은 아니다 */
  isRefreshing: boolean;
}

export interface RecommendOptions {
  /** 사람이 고른 문단 - AI 작업을 쌓을 때 그 문단이 든 덩이가 앞 순위다. 열쇠에 넣지 않는다(덩이 안에서 움직여도 다시 묻지 않게) */
  focusParagraphId: number | null;
  /** 사람이 이미 보낸 문단인가(배정됐거나 보내는 중) - AI 순위가 도착해도 그 문단의 후보는 바꿔 그리지 않는다 */
  isSent: (paragraphId: number) => boolean;
  /** 사람이 고른 AI 순위 모델 - 이번에 쌓는 작업에만 싣는다. 열쇠에 넣어 바꾸면 덩이를 다시 묻는다(이미 제안이 있는 문단은 서버가 그 제안을 그대로 준다) */
  model?: string;
  /** 이미 보낸 문단인데 사람이 Get suggestions를 눌렀다 - 서버가 그 문단도 AI에 묻는다(asked_paragraph_id) */
  askedParagraphId?: number | null;
  /** 고른 문단 안 줄을 골랐다 - 문단 작업의 순위를 올리지 않는다(suggest-model.shouldTellFocus) */
  isLinePicked?: boolean;
}

const NO_CANDIDATES: ReadonlyMap<number, readonly RecommendCandidate[]> = new Map();
const NO_HINTS: ReadonlySet<number> = new Set();

interface Shown {
  data: Recommendations | null;
  /** 보일 답 - data에서 옛 답을 보이는 고른 문단의 항목만 앞의 것으로 둔 것 */
  view: Recommendations | null;
  /** data를 받은 열쇠(덩이 · 거름 · revision) - 같은 열쇠로 다시 받은 답(AI 순위가 끝남)인지 가린다. 받기가 실패하면 앞 열쇠 그대로다 */
  baseKey: string;
  byParagraph: ReadonlyMap<number, readonly RecommendCandidate[]>;
}

interface AiRound {
  signature: string;
  round: number;
}

/** paragraphIds가 비면 묻지 않는다. tobeDocIds는 사람이 고른 To-be 문서 거름(문자열 id), revision은 화면이 본 매핑의 revision */
export function useRecommendations(
  bundleId: number,
  paragraphIds: readonly number[],
  tobeDocIds: readonly string[],
  revision: number,
  { focusParagraphId, isSent, model, askedParagraphId = null, isLinePicked = false }: RecommendOptions,
): RecommendationsState {
  const signature = useAiBundleSignature(bundleId, "section_rank");
  // 고른 문단을 서버에 이미 알렸나 - 덩이를 물을 때 실은 문단, 따로 물은 문단
  const toldFocus = useRef<number | null>(null);
  const [aiRound, setAiRound] = useState<AiRound>({ signature, round: 0 });
  const [shown, setShown] = useState<Shown>({ data: null, view: null, baseKey: "", byParagraph: NO_CANDIDATES });
  const isAiPending = shown.data?.ai.state === "pending";
  // AI 작업이 쌓이거나 끝나 지문이 바뀌었고 기다리는 중이면 한 바퀴 더 - 바퀴는 늘기만 해서 지나간 열쇠(캐시)로 돌아가지 않는다
  if (signature !== aiRound.signature) setAiRound({ signature, round: isAiPending ? aiRound.round + 1 : aiRound.round });
  const baseKey = `${bundleId}|${revision}|${tobeDocIds.join(",")}|${paragraphIds.join(",")}|${askedParagraphId ?? ""}|${model ?? ""}`;
  const inputKey = paragraphIds.length === 0 ? null : `${baseKey}|ai${aiRound.round}`;
  const askedBody = askedParagraphId === null ? {} : { asked_paragraph_id: askedParagraphId };
  const loaded = useLoaded(
    (signal) => {
      toldFocus.current = focusParagraphId;
      const body = { paragraph_ids: [...paragraphIds], tobe_doc_ids: tobeDocIds.map(Number), ...(focusParagraphId === null ? {} : { focus_paragraph_id: focusParagraphId }), ...askedBody, ...(model === undefined ? {} : { model }) };
      return getRecommendations(bundleId, body, signal).then((data) => {
        // 이번 요청이 작업을 쌓았을 수 있다 - 상단 바 목록을 바로 다시 물어 지문이 따라오게 한다
        if (data.ai.state === "pending") pokeAiJobs();
        return data;
      });
    },
    inputKey,
    { cacheSize: CACHE_PAGES, canCache: (answer) => answer.ai.state !== "pending" },
  );
  const data = loaded.data;
  const [shownKey, setShownKey] = useState(baseKey);
  if (!loaded.isLoading && shownKey !== baseKey) setShownKey(baseKey);
  if (data !== shown.data) {
    // 열쇠가 그대로면 AI 순위가 끝나 다시 받은 답이다 - 저장 · 거름으로 열쇠가 바뀐 답은 그대로 받는다(앞 문단 가산이 달라졌다)
    const next = data === null || shown.baseKey !== baseKey ? data : keepStaleFocusItem(shown.view, data, focusParagraphId);
    const incoming = next === null ? NO_CANDIDATES : new Map(next.items.map((item) => [item.paragraph_id, item.candidates]));
    setShown({ data, view: next, baseKey, byParagraph: keepShownCandidates(shown.byParagraph, incoming, isSent) });
  }
  const view = shown.data === data ? shown.view : data;
  const isTelling = shouldTellFocus({
    focusParagraphId,
    aiState: data === null ? null : data.ai.state,
    candidates: focusParagraphId === null ? undefined : shown.byParagraph.get(focusParagraphId),
    isSent: focusParagraphId !== null && isSent(focusParagraphId),
    isLinePicked,
  });
  const isFocusSettled = useDelayedFlag(isTelling, FOCUS_TELL_DELAY_MS, String(focusParagraphId));
  const tobeKey = tobeDocIds.join(",");
  useEffect(() => {
    if (!isFocusSettled || focusParagraphId === null || toldFocus.current === focusParagraphId) return;
    toldFocus.current = focusParagraphId;
    const controller = new AbortController();
    const body = { paragraph_ids: [focusParagraphId], tobe_doc_ids: tobeKey === "" ? [] : tobeKey.split(",").map(Number), focus_paragraph_id: focusParagraphId, ...(askedParagraphId === null ? {} : { asked_paragraph_id: askedParagraphId }), ...(model === undefined ? {} : { model }) };
    getRecommendations(bundleId, body, controller.signal).then(
      (answer) => {
        if (answer.ai.state === "pending") pokeAiJobs();
      },
      () => {
        // 순위 올리기는 덤이다 - 실패해도 덩이 응답과 미리 돌리기 작업이 그대로 돌고, 받기 실패는 덩이 요청이 알린다. 끊긴 것이 아니면 다음에 다시 알린다
        if (!controller.signal.aborted) toldFocus.current = null;
      },
    );
    return () => controller.abort();
  }, [bundleId, focusParagraphId, isFocusSettled, tobeKey, model, askedParagraphId]);
  const hints = view === null ? NO_HINTS : new Set(view.items.filter((item) => item.deleted_hint).map((item) => item.paragraph_id));
  const aiPendingParagraphs = view === null ? NO_HINTS : new Set(view.items.filter((item) => item.ai_pending).map((item) => item.paragraph_id));
  const aiModels: ReadonlyMap<number, string> = new Map(view === null ? [] : view.items.filter((item) => item.ai_model !== "").map((item) => [item.paragraph_id, item.ai_model]));
  const aiSwitched: ReadonlyMap<number, string> = new Map(
    view === null ? [] : view.items.filter((item) => item.ai_model !== "" && item.ai_switched_from !== "").map((item) => [item.paragraph_id, item.ai_switched_from]),
  );
  return {
    byParagraph: shown.data === data ? shown.byParagraph : NO_CANDIDATES,
    deletedHints: hints,
    aiPendingParagraphs,
    aiModels,
    aiSwitched,
    aiState: data?.ai.state ?? "off",
    failed: loaded.error !== null,
    isLoading: loaded.isLoading,
    isRefreshing: loaded.isLoading && data !== null && shownKey !== baseKey,
  };
}
