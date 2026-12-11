// 아이콘 화면의 순수 규칙(N06) - 줄 글을 글 조각 · 아이콘 칩으로 나누기, 이름 칸의 입력, 메타파일(EMF · WMF) 알아보기.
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

/** 묶음 이름 저장 입력 - 이름은 하나(출력 언어와 상관없이), 앞뒤 빈칸만 뗀다. 빈 이름은 묶음 이름을 지운다 */
export function buildIconNameInput(name: string): IconNameInput {
  return { name: name.trim() };
}

/** 창에서 처음 보이는 이름 - 묶음 · 사전 이름(없으면 빈 칸) */
export function readShownIconName(kind: BundleIcon): string {
  return kind.name ?? "";
}

/** Save가 보낼 것 - 처음 값과 다른 칸만. 비운 칸은 묶음 이름이 있을 때만 지우기(사전 이름만 있으면 지울 것이 없다) */
export function listIconNameChanges(kinds: readonly BundleIcon[], drafts: Readonly<Record<string, string>>): { md5: string; name: string }[] {
  const changes: { md5: string; name: string }[] = [];
  for (const kind of kinds) {
    const draft = drafts[kind.md5];
    if (draft === undefined) continue;
    const name = draft.trim();
    if (name === readShownIconName(kind)) continue;
    if (name === "" && kind.source !== "bundle") continue;
    changes.push({ md5: kind.md5, name });
  }
  return changes;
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
