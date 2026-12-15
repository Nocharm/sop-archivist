// 연습 안내 글의 꼴(사용자 결정 2026-12-16) - 맨 위 한 줄이 지금 할 일이고, 그 아래는 아이콘 하나 + 짧은 말(알아둘 것) · 번호 줄(글쇠 차례) ·
// 아이콘으로 줄이기 어려운 문장이다. 글(i18n practice.*)은 줄바꿈으로 줄을 나누고 줄 머리로 종류를 적는다: "[ok] …" 아이콘 줄, "1) …" 번호 줄, 그 밖은 문장.
// 줄 안에서는 **굵게**(화면 글자 이름) · `글쇠` · ~~줄 그은 말~~. 꼴을 지키는지는 coach-text.test.ts가 문구 전부를 본다.

/** 아이콘 줄의 뜻 - 그림은 practice-coach.tsx가 고른다 */
export const COACH_ICONS = ["ok", "info", "warn", "next", "send", "deleted", "hide", "excel", "undo", "similar", "minus", "plus"] as const;
export type CoachIcon = (typeof COACH_ICONS)[number];

export type CoachLine =
  | { kind: "row"; icon: CoachIcon; text: string }
  | { kind: "num"; n: number; text: string }
  | { kind: "line"; text: string };

export interface CoachText {
  /** 지금 할 일(보기만 하는 스텝은 무엇을 보는지) */
  lead: string;
  lines: CoachLine[];
}

export type CoachSpan = { kind: "text" | "bold" | "key" | "strike"; text: string };

const ROW = /^\[(\w+)\] (.+)$/;
const NUM = /^(\d)\) (.+)$/;
const SPAN = /\*\*(.+?)\*\*|`(.+?)`|~~(.+?)~~/g;

function isCoachIcon(name: string): name is CoachIcon {
  return (COACH_ICONS as readonly string[]).includes(name);
}

/** 글 → 할 일 한 줄과 그 아래 줄들. 모르는 아이콘 이름은 던진다(문구와 그림이 어긋났다) */
export function parseCoachText(text: string): CoachText {
  const [lead = "", ...rest] = text.split("\n");
  const lines = rest.map((raw): CoachLine => {
    const row = ROW.exec(raw);
    if (row !== null) {
      if (!isCoachIcon(row[1])) throw new Error(`practice: unknown coach icon "${row[1]}" - use one of ${COACH_ICONS.join(", ")}`);
      return { kind: "row", icon: row[1], text: row[2] };
    }
    const num = NUM.exec(raw);
    return num === null ? { kind: "line", text: raw } : { kind: "num", n: Number(num[1]), text: num[2] };
  });
  return { lead, lines };
}

/** 줄 안의 꾸밈 - **굵게** · `글쇠` · ~~줄 그은 말~~ */
export function splitCoachSpans(text: string): CoachSpan[] {
  const spans: CoachSpan[] = [];
  let at = 0;
  for (const match of text.matchAll(SPAN)) {
    if (match.index > at) spans.push({ kind: "text", text: text.slice(at, match.index) });
    spans.push(match[1] !== undefined ? { kind: "bold", text: match[1] } : match[2] !== undefined ? { kind: "key", text: match[2] } : { kind: "strike", text: match[3] });
    at = match.index + match[0].length;
  }
  if (at < text.length) spans.push({ kind: "text", text: text.slice(at) });
  return spans;
}

/** 꾸밈 표시를 뗀 글 - 길이를 잴 때 */
export function stripCoachMarks(text: string): string {
  return splitCoachSpans(text).map((span) => span.text).join("");
}
