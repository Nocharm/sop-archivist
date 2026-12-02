// 배정 화면에서 보낼 곳(새 문서·WI 단계)을 더하고 지울 때의 규칙 - 단추를 미리 잠그는 근거다. 서버는 저장할 때 같은 규칙을 다시 검사한다.

import type { TargetDoc, TargetDocType, ToBe } from "./api-sop";

/** 지울 수 없는 이유 - 올린 파일의 문서, 문장이 든 자리, 아래 WI가 남은 SOP */
export type RemoveBlock = "written" | "hasSentences" | "hasChildren";

export function getDocRemoveBlock(tobe: ToBe, doc: TargetDoc): RemoveBlock | null {
  if (doc.entrance !== "assign") return "written";
  if ((tobe.sentence_counts ?? []).some((row) => row.target_doc_id === doc.id)) return "hasSentences";
  if (tobe.docs.some((other) => other.parent_code === doc.code)) return "hasChildren";
  return null;
}

export function getStepRemoveBlock(tobe: ToBe, doc: TargetDoc, stepNo: number): RemoveBlock | null {
  return (tobe.sentence_counts ?? []).some((row) => row.target_doc_id === doc.id && row.wi_step === stepNo) ? "hasSentences" : null;
}

/** 그 단계에 든 문장 수 - 없으면 0 */
export function getStepCount(tobe: ToBe, docId: number, stepNo: number): number {
  return (tobe.sentence_counts ?? []).find((row) => row.target_doc_id === docId && row.wi_step === stepNo)?.count ?? 0;
}

export interface NewDocDraft {
  code: string;
  docType: TargetDocType;
}

export type NewDocProblem = "codeRequired" | "codeTaken";

/** 새 문서 입력의 문제 - 없으면 null. 번호는 목록에서 하나뿐이다(앞뒤 공백은 뺀다) */
export function checkNewDoc(tobe: ToBe, draft: NewDocDraft): NewDocProblem | null {
  const code = draft.code.trim();
  if (code === "") return "codeRequired";
  if (tobe.docs.some((doc) => doc.code === code)) return "codeTaken";
  return null;
}

/** 방금 더한 단계의 번호 - 서버는 가장 큰 번호 다음을 준다. 응답에 그 문서의 단계가 없으면 null */
export function findLastStep(tobe: ToBe, docCode: string): number | null {
  const steps = tobe.wi_steps.filter((step) => step.code === docCode).map((step) => step.step_no);
  return steps.length > 0 ? Math.max(...steps) : null;
}
