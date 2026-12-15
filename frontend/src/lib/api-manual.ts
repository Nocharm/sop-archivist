// 설명서 채팅(POST /api/manual/ask, api-contract.md 7.8) - 질문에 맞는 설명서 절과 사내 모델의 짧은 답. 질문 · 답은 서버 어디에도 남지 않는다.
import { apiFetch } from "./api";

export interface ManualSectionLink {
  /** /manual#id */
  id: string;
  title: string;
}

export interface ManualAskAnswer {
  /** ok 답 있음 · off AI 꺼짐(링크만) · failed 호출 실패나 읽을 수 없는 답(링크만) · no_match 맞는 절이 없어 묻지 않았다 */
  ai: "ok" | "off" | "failed" | "no_match";
  answer: string | null;
  /** 답한 모델(선택자) */
  model: string | null;
  failure: string | null;
  /** 실은 절 - 질문에 맞는 차례, 지금 화면의 절은 끝에 */
  sections: ManualSectionLink[];
  /** sections 가운데 답이 기댄 절 id */
  cited: string[];
}

export interface ManualAskBody {
  question: string;
  /** 지금 화면의 설명서 절 id */
  screen?: string;
  /** 지금 화면의 상황(lib/manual-situation.ts) - 보인 글 줄과 절 고르기 부호. 끄면 없다 */
  situation?: { lines: { label: string; text: string }[]; codes: string[] };
  model?: string;
}

export function askManual(body: ManualAskBody, signal?: AbortSignal): Promise<ManualAskAnswer> {
  return apiFetch<ManualAskAnswer>("/manual/ask", { method: "POST", body: JSON.stringify(body), signal });
}
