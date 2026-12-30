// 상단 바·홈·부여 대상 선택기가 같이 쓰는 사용자 표시 이름 규칙 - 한국어 UI는 korean_name 우선, 이름이 비면 login_id.
import type { Me } from "./api";
import type { Lang } from "./i18n-messages";

/** 이름이 비었으면 빈 글 - 로그인 ID를 따로 보이는 자리(사용 현황 칩)용 */
export function getPersonName(person: Pick<Me, "name" | "korean_name">, lang: Lang): string {
  return (lang === "ko" && person.korean_name) || person.name;
}

export function getDisplayName(me: Pick<Me, "login_id" | "name" | "korean_name">, lang: Lang): string {
  // 직원 행이 없는 첫 로그인은 name이 비어 있다 - 화면이 빈 칸이 되지 않게 login_id로 보인다
  return getPersonName(me, lang) || me.login_id;
}
