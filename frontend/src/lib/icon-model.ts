// 아이콘 화면의 순수 규칙(N06) - 줄 글을 글 조각 · 아이콘 칩으로 나누기, 출력 언어 이름 칸의 입력, 메타파일(EMF · WMF) 알아보기.
// 이름 고르기는 서버가 한다(icon_rules.resolve_icon_name) - 여기는 받은 토큰의 name을 그대로 쓴다.

import type { BundleIcon, IconNameInput, IconToken } from "./api-icons";

export type IconTextPart = { kind: "text"; text: string } | { kind: "icon"; token: IconToken; index: number };

/** 줄 글을 아이콘 자리(at)에서 나눈다 - 같은 자리 둘은 토큰 차례대로, 글 밖 자리는 글 끝으로 */
export function splitIconText(text: string, tokens: readonly IconToken[]): IconTextPart[] {
  if (tokens.length === 0) return [{ kind: "text", text }];
  const placed = tokens
    .map((token, index) => ({ token, index, at: Math.min(Math.max(token.at, 0), text.length) }))
    .sort((a, b) => a.at - b.at || a.index - b.index);
  const parts: IconTextPart[] = [];
  let from = 0;
  for (const { token, index, at } of placed) {
    if (at > from) parts.push({ kind: "text", text: text.slice(from, at) });
    parts.push({ kind: "icon", token, index });
    from = at;
  }
  if (from < text.length) parts.push({ kind: "text", text: text.slice(from) });
  return parts;
}

/** 묶음 이름 저장 입력 - 출력 언어 칸은 적은 글, 다른 언어 칸은 지금 묶음 이름 그대로(접어 둔 칸을 고쳤으면 그 값) */
export function buildIconNameInput(lang: "ko" | "en", own: string, other: string): IconNameInput {
  return lang === "ko" ? { name_ko: own.trim(), name_en: other.trim() } : { name_ko: other.trim(), name_en: own.trim() };
}

/** 판의 두 목록 - 이름 없는 종류(위)와 이름 있는 종류(접어 둔 아래). 서버가 정한 차례를 그대로 둔다 */
export function splitBundleIcons(kinds: readonly BundleIcon[]): { unnamed: BundleIcon[]; named: BundleIcon[] } {
  return { unnamed: kinds.filter((kind) => kind.name === null), named: kinds.filter((kind) => kind.name !== null) };
}

/** EMF 머리(" EMF" 표식)와 WMF(자리 지정 머리 또는 형식 0001/0002)를 바이트로 알아본다 - MIME은 믿지 않는다(서버는 모르는 형식을 octet-stream으로 준다) */
export function isMetafile(view: DataView): boolean {
  if (view.byteLength >= 44 && view.getUint32(0, true) === 1 && view.getUint32(40, true) === 0x464d4520) return true;
  if (view.byteLength >= 22 && view.getUint32(0, true) === 0x9ac6cdd7) return true;
  return view.byteLength >= 18 && [1, 2].includes(view.getUint16(0, true)) && view.getUint16(2, true) === 9;
}
