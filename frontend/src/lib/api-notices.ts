// 공지 API - 보기(/notices, 로그인한 누구나)와 관리(/admin/notices, 권한 notice.manage). 게시 중 · 저절로 열기 판정은 backend app/notices.py.
import { apiFetch } from "./api";

export type NoticeImportance = "important" | "normal";
export type NoticeStatus = "scheduled" | "live" | "ended";

export interface FeedNotice {
  id: number;
  title: string;
  body_md: string;
  importance: NoticeImportance;
  starts_at: string;
  ends_at: string | null;
  is_read: boolean;
}

export interface NoticeFeed {
  /** 게시 중만, 최신 먼저 */
  notices: FeedNotice[];
  /** 저절로 열 공지 - 안 읽은 중요 공지 가운데 가장 최근 것(서버가 정한다) */
  auto_open_id: number | null;
}

export interface ManagedNotice {
  id: number;
  title: string;
  body_md: string;
  importance: NoticeImportance;
  status: NoticeStatus;
  /** KST 날짜 YYYY-MM-DD */
  start_date: string;
  end_date: string | null;
  draft_file: string | null;
  read_count: number;
  /** 게시 기간에 들어온 사람 ∪ 읽은 사람 */
  visitor_count: number;
  updated_by: string;
  updated_at: string;
}

export interface NoticeInput {
  title: string;
  body_md: string;
  importance: NoticeImportance;
  start_date: string;
  /** null = 끝 없음 */
  end_date: string | null;
  draft_file: string | null;
}

export interface NoticeDraftItem {
  file: string;
  title: string;
  /** 이 파일로 올린 공지가 있다 */
  posted: boolean;
}

export interface NoticeDraft {
  file: string;
  title: string;
  body_md: string;
}

export function fetchNoticeFeed(signal?: AbortSignal): Promise<NoticeFeed> {
  return apiFetch<NoticeFeed>("/notices", { signal });
}

export function markNoticeRead(id: number): Promise<void> {
  return apiFetch<void>(`/notices/${id}/read`, { method: "POST" });
}

export function listManagedNotices(signal?: AbortSignal): Promise<ManagedNotice[]> {
  return apiFetch<ManagedNotice[]>("/admin/notices", { signal });
}

export function createNotice(input: NoticeInput): Promise<ManagedNotice> {
  return apiFetch<ManagedNotice>("/admin/notices", { method: "POST", body: JSON.stringify(input) });
}

export function updateNotice(id: number, patch: Partial<NoticeInput>): Promise<ManagedNotice> {
  return apiFetch<ManagedNotice>(`/admin/notices/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export function deleteNotice(id: number): Promise<void> {
  return apiFetch<void>(`/admin/notices/${id}`, { method: "DELETE" });
}

export function listNoticeDrafts(): Promise<NoticeDraftItem[]> {
  return apiFetch<NoticeDraftItem[]>("/admin/notices/drafts");
}

export function fetchNoticeDraft(file: string): Promise<NoticeDraft> {
  return apiFetch<NoticeDraft>(`/admin/notices/drafts/${encodeURIComponent(file)}`);
}
