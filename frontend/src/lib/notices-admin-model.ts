// 관리 공지 폼의 판정 - 입력 검사(서버 422와 같은 한도) · 초안 불러오기 전 덮어쓰기 확인 · 게시 기간 꼴.
import type { NoticeInput } from "./api-notices";

export const NOTICE_TITLE_MAX = 200; // backend routers/notices.py TITLE_MAX와 같은 값
export const NOTICE_BODY_MAX = 20_000; // backend routers/notices.py BODY_MAX와 같은 값

export type NoticeFormError = "title_empty" | "title_long" | "body_long" | "end_before_start";

export function validateNoticeForm(form: NoticeInput): NoticeFormError | null {
  const title = form.title.trim();
  if (title === "") return "title_empty";
  if (title.length > NOTICE_TITLE_MAX) return "title_long";
  if (form.body_md.length > NOTICE_BODY_MAX) return "body_long";
  // YYYY-MM-DD는 글자 순서 = 날짜 순서
  if (form.end_date !== null && form.end_date < form.start_date) return "end_before_start";
  return null;
}

/** 쓴 것이 있으면 초안으로 덮기 전에 묻는다 */
export function shouldConfirmDraftOverwrite(form: NoticeInput): boolean {
  return form.title.trim() !== "" || form.body_md.trim() !== "";
}

/** "12-20 ~" · "12-18 ~ 12-24" - 표에서 해는 뺀다 */
export function formatPeriod(startDate: string, endDate: string | null): string {
  const start = startDate.slice(5);
  return endDate === null ? `${start} ~` : `${start} ~ ${endDate.slice(5)}`;
}
