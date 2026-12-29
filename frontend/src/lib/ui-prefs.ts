// 사람마다 브라우저에 두는 화면 설정과 언어. 값은 <html> data 속성으로 내리고 CSS가 받는다(디자인 문서 7절).
// 서버 레이아웃도 읽는 순수 모듈이다. 읽고 쓰는 훅은 use-ui-pref.ts. 첫 페인트 전에 layout <head>의 부트 스크립트가 속성을 붙여, 저장값이 기본값과 다른 사람에게도 기본 배치가 먼저 보이지 않는다.
import type { Lang } from "@/lib/i18n-messages";

export const UI_PREFS = {
  shell: { key: "sopa.shell", attr: "data-shell", values: ["rail", "bar"], fallback: "rail" },
  sourceFontKo: { key: "sopa.sourceFontKo", attr: "data-src-ko", values: ["pretendard", "malgun", "batang"], fallback: "pretendard" },
  // 다크는 토큰만 바꾼다(tokens.css :root[data-theme="dark"]) - 화면 코드는 테마를 분기하지 않는다
  theme: { key: "sopa.theme", attr: "data-theme", values: ["light", "dark"], fallback: "light" },
  // As-is · To-be Tree 줄 글의 줄 수(2L / 1L) - 두 Tree가 함께 따른다(styles/tree-row.css, D5)
  treeLines: { key: "sopa.treeLines", attr: "data-tree-lines", values: ["2", "1"], fallback: "2" },
  // 보낸 곳이 있는 As-is 줄의 톤 - 옅은 바탕 / 회색 바탕(사용자 결정 2026-12-29, 사용자 메뉴 Layout). 색은 styles/assign.css --sent-row · --sent-ink
  sentRows: { key: "sopa.sentRows", attr: "data-sent-rows", values: ["soft", "gray"], fallback: "soft" },
  // 찾기의 Similar 수준(lib/tree-search.ts SIMILAR_LEVEL_SHARE) - CSS는 쓰지 않고 값만 기억한다
  similarLevel: { key: "sopa.similarLevel", attr: "data-similar-level", values: ["wide", "normal", "narrow"], fallback: "normal" },
  // 찾기의 Meaning(뜻으로 찾기)을 켤지 - 서버가 되는지와 따로 사람이 끈다. CSS는 쓰지 않고 값만 기억한다
  meaningFind: { key: "sopa.meaningFind", attr: "data-meaning-find", values: ["on", "off"], fallback: "on" },
  // Batch 조절값 셋(사용자 결정 2026-12-15 Q1 · d1 · d2) - 낱말 적중률(%) · 글자 하한 · 뜻 거름(lib/batch-model.ts BATCH_HIT · BATCH_MIN_CHARS). CSS는 쓰지 않고 값만 기억한다
  batchHit: { key: "sopa.batchHit", attr: "data-batch-hit", values: ["50", "55", "60", "65", "70", "75", "80", "85", "90", "95", "100"], fallback: "80" },
  batchMinChars: { key: "sopa.batchMinChars", attr: "data-batch-min-chars", values: ["5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "30", "31", "32", "33", "34", "35", "36", "37", "38", "39", "40"], fallback: "15" },
  batchMeaning: { key: "sopa.batchMeaning", attr: "data-batch-meaning", values: ["off", "wide", "normal", "narrow"], fallback: "normal" },
  // 공지 창 왼쪽 목록을 접었나 - 본문을 넓게 읽으려고 접는다(사용자 요청 2026-12-14). CSS는 쓰지 않고 값만 기억한다
  noticeList: { key: "sopa.noticeList", attr: "data-notice-list", values: ["open", "folded"], fallback: "open" },
  sourceFontEn: {
    key: "sopa.sourceFontEn",
    attr: "data-src-en",
    values: ["arial", "pretendard", "times", "calibri"],
    fallback: "arial",
  },
} as const;

export type UiPrefName = keyof typeof UI_PREFS;
export type UiPrefValue<N extends UiPrefName> = (typeof UI_PREFS)[N]["values"][number];

export const LANG_KEY = "sopa.lang";
export const LANGS: readonly Lang[] = ["en", "ko"];
export const DEFAULT_LANG: Lang = "en";

/** 설정이 바뀌면 이 창 안에서 알리는 이벤트 이름(use-ui-pref.ts가 듣는다). */
export const UI_PREFS_CHANGE_EVENT = "sopa:ui-prefs";

/** SSR HTML에 그대로 찍는 기본 속성 - 부트 스크립트가 저장값으로 덮는다. */
export function getDefaultPrefAttrs(): Record<string, string> {
  return Object.fromEntries(Object.values(UI_PREFS).map((pref) => [pref.attr, pref.fallback]));
}

/** layout <head>에 인라인으로 넣는 부트 스크립트. 저장소 접근이 막힌 브라우저에서도 기본값으로 그린다. */
export function buildPrefsBootScript(): string {
  const prefs = Object.values(UI_PREFS).map(({ key, attr, values }) => ({ key, attr, values }));
  const config = JSON.stringify({ prefs, lang: { key: LANG_KEY, values: LANGS } });
  return `(function(){try{var c=${config},d=document.documentElement,s=window.localStorage;c.prefs.forEach(function(p){var v=s.getItem(p.key);if(p.values.indexOf(v)>=0)d.setAttribute(p.attr,v)});var l=s.getItem(c.lang.key);if(c.lang.values.indexOf(l)>=0)d.lang=l}catch(e){}})();`;
}
