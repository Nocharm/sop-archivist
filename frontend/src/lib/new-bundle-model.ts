// New bundle 창의 입력 판정 - 제목이 있고 출력 언어를 골라야 만들 수 있다. 출력 언어에는 기본값이 없다(만든 뒤 바꿀 수 없어 일부러 고르게 한다).

import { BUNDLE_TITLE_MAX, JUSTIFICATION_MAX, type BundleCreateInput, type OutputLang } from "./api-bundles";

export interface NewBundleDraft {
  title: string;
  /** 아직 고르지 않았으면 null */
  outputLang: OutputLang | null;
  justification: string;
}

export const EMPTY_NEW_BUNDLE: NewBundleDraft = { title: "", outputLang: null, justification: "" };

/** 보낼 본문 - 만들 수 없는 입력이면 null(만들기 단추가 꺼진다). 제목은 앞뒤 공백을 걷는다 */
export function buildBundleInput(draft: NewBundleDraft): BundleCreateInput | null {
  const title = draft.title.trim();
  if (title === "" || title.length > BUNDLE_TITLE_MAX) return null;
  if (draft.outputLang === null) return null;
  if (draft.justification.length > JUSTIFICATION_MAX) return null;
  return { title, output_lang: draft.outputLang, default_justification: draft.justification };
}
