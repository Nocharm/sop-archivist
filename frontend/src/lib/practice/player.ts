// 연습(/practice)의 녹화 재생 - backend가 낸 응답(recording.json)을 상태마다 그대로 돌려준다. 아무것도 계산하지 않는다(판정은 서버 한 곳, 제품 명세 §3 G15).
// 상태는 한 줄로 늘어서고 쓰기 하나가 다음 상태 하나다: 지금 기다리는 쓰기와 같으면 그 응답을 주고 다음으로, 다르면 거절(rule practice_only)하고 그대로.
// 서버로 놓아 주는 것은 PASS_THROUGH의 읽기와 그 사람의 공지 읽음(NOTICE_READ)뿐이라, 연습 중의 쓰기가 묶음 자료에 닿는 길은 없다.
// 녹화 밖에서 정한 것은 모델 칩을 보이려는 둘뿐이다 - AI 모델 목록(PRACTICE_AI_MODELS)과 추천 응답의 AI 상태(PRACTICE_AI_STATE).
import type { ApiStandIn } from "../api";
import type { UserAiModels } from "../api-ai";

export interface PracticeWrite {
  path: string;
  /** 화면이 보내야 하는 것 - revision은 빠져 있다 */
  body: Record<string, unknown>;
  /** bodies 자리 */
  response: number;
  /** 사람이 쳐서 채우는 body 칸 - 빈 글만 아니면 무엇이든 받는다(Batch의 새 Justification). 응답은 녹화한 글 그대로다 */
  free?: string[];
}

export interface Recording {
  bundleId: number;
  /** 장면이 문단을 가리키는 이름 → id */
  targets: Record<string, number>;
  revisions: number[];
  /** 상태마다 "GET /bundles/…" → bodies 자리 */
  reads: Record<string, number | undefined>[];
  writes: PracticeWrite[];
  bodies: unknown[];
}

export interface Player {
  answer: ApiStandIn;
  readState: () => number;
  /** 장면 건너뛰기 - 화면은 이 뒤에 다시 붙인다(읽기를 새 상태에서 다시 하게) */
  jumpTo: (state: number) => void;
  /** 쓰기를 받아 다음 상태로 갈 때마다(거절한 쓰기는 부르지 않는다). 푸는 함수를 돌려준다 */
  onWrite: (listener: () => void) => () => void;
}

/** 연습 중에도 서버가 답하는 읽기 - 누구인지와 상단 막대의 AI 작업 목록 · 공지. 묶음 자료는 하나도 없다 */
const PASS_THROUGH: ReadonlySet<string> = new Set(["/me", "/ai/jobs/recent", "/notices"]);
/**
 * 고를 AI 모델 - 연습이 정한 목록이다(서버로 묻지 않는다). 모델 칩을 보이는 스텝이 있어 둘을 켠 것으로 둔다 - 이름은 지어낸 것이다.
 * 그 사람이 이 탭에 고른 모델(sessionStorage)은 이 목록에 없어도 지우지 않는다: 칩은 기능의 모델로 보일 뿐이고(ai-model-choice.ts pickEffectiveModel),
 * 고르기는 연습이 막는다(칩은 show 자리다)
 */
export const PRACTICE_AI_MODELS: UserAiModels = {
  enabled: true,
  models: [
    { selector: "sample-model-a", endpoint: "sample-server", model: "sample-model-a", dot: "ok" },
    { selector: "sample-model-b", endpoint: "sample-server", model: "sample-model-b", dot: "ok" },
  ],
  features: { section_rank: "sample-model-a", change_summary: "sample-model-a" },
};
/**
 * 추천 응답의 AI 상태 - 칩은 AI가 켜진 추천에서만 그린다. 녹화는 AI 없이 했으니 순위가 다 된 것(ready)으로 둔다. 후보 · 차례 · Deleted?는 녹화
 * 그대로라 AI가 보탠 판정은 없다(AI 꼬리표도 없다)
 */
const PRACTICE_AI_STATE = { state: "ready" } as const;
// 공지 읽음 - 연습 자료가 아니라 그 사람의 실제 읽음이라 서버로 보낸다(막히면 중요 공지가 다음에 또 저절로 열린다)
const NOTICE_READ = /^\/notices\/\d+\/read$/;
/** 사람이 달리 정해도 되는 칸 - revision · base_revision(녹화 때와 다르다) · origin(글쇠냐 단추냐) · name(표 이름 창에서 고친 이름) */
const FREE_FIELDS: ReadonlySet<string> = new Set(["revision", "base_revision", "origin", "name"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const NOTHING_TYPED: ReadonlySet<string> = new Set();

/** 보낸 것이 녹화한 쓰기인가 - 녹화에 있는 칸이 모두 같아야 하고, 보낸 쪽에만 있는 빈 칸은 넘긴다. typed는 그 쓰기의 free(빈 글이 아닌 글이면 된다) */
export function isSameWrite(recorded: unknown, sent: unknown, typed: ReadonlySet<string> = NOTHING_TYPED): boolean {
  if (Array.isArray(recorded)) {
    return Array.isArray(sent) && recorded.length === sent.length && recorded.every((item, at) => isSameWrite(item, sent[at], typed));
  }
  if (isRecord(recorded)) {
    if (!isRecord(sent)) return false;
    const keys = new Set([...Object.keys(recorded), ...Object.keys(sent)]);
    return [...keys].every((key) => {
      if (FREE_FIELDS.has(key)) return true;
      if (typed.has(key)) return typeof sent[key] === "string" && sent[key].trim() !== "";
      if (!(key in recorded)) return sent[key] === null || sent[key] === undefined || sent[key] === "";
      return isSameWrite(recorded[key], sent[key], typed);
    });
  }
  return recorded === sent;
}

function answerJson(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

/** 물은 문단의 추천만 - 녹화는 모든 문단의 것을 한 번에 담는다. AI 상태는 연습의 것(PRACTICE_AI_STATE) */
function pickAsked(answer: unknown, asked: unknown): unknown {
  if (!isRecord(answer) || !Array.isArray(answer.items)) return answer;
  if (!isRecord(asked) || !Array.isArray(asked.paragraph_ids)) return { ...answer, ai: PRACTICE_AI_STATE };
  const ids: ReadonlySet<unknown> = new Set(asked.paragraph_ids);
  return { ...answer, items: answer.items.filter((item) => isRecord(item) && ids.has(item.paragraph_id)), ai: PRACTICE_AI_STATE };
}

export function createPlayer(recording: Recording): Player {
  let state = 0;
  const listeners = new Set<() => void>();
  const writePaths = new Set(recording.writes.map((write) => write.path));

  function answerRead(method: string, path: string, body: unknown): Promise<Response> {
    const reads = recording.reads[state];
    // 미리보기는 커서 문단을 쿼리로 싣는다(around_paragraph) - 예시 문서는 한 창에 다 들어가 쿼리 없이 녹화했다
    const seat = reads[`${method} ${path}`] ?? reads[`${method} ${path.split("?")[0]}`];
    if (seat === undefined) {
      console.error(`practice: no recorded answer for ${method} ${path} in state ${state} - add it to backend/scripts/dump_practice.py`);
      return answerJson({ detail: { code: "practice_only" } }, 404);
    }
    const answer = recording.bodies[seat];
    if (path.endsWith("/recommendations")) return answerJson(pickAsked(answer, body));
    return answerJson(isRecord(answer) && "revision" in answer ? { ...answer, revision: recording.revisions[state] } : answer);
  }

  return {
    answer: (path, method, body) => {
      if (method === "GET" && PASS_THROUGH.has(path)) return null;
      if (method === "GET" && path === "/ai/models") return answerJson(PRACTICE_AI_MODELS);
      if (method === "POST" && NOTICE_READ.test(path)) return null;
      if (!writePaths.has(path)) return answerRead(method, path, body);
      const next = recording.writes[state];
      if (next === undefined || next.path !== path || !isSameWrite(next.body, body, new Set(next.free))) {
        return answerJson({ detail: { code: "practice_only" } }, 422);
      }
      state += 1;
      for (const listener of listeners) listener();
      return answerJson(recording.bodies[next.response]);
    },
    readState: () => state,
    jumpTo: (next) => {
      state = next;
    },
    onWrite: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
