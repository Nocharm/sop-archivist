// 아이콘 API(N06) - 묶음 아이콘 판(구성원) · 사전 관리(`reference.manage`) · 그림 주소(docs/architecture/api-contract.md 3.1절).
// 이름 고르기(묶음 > 사전 > 다른 묶음 제안)는 서버가 한다 - 화면은 받은 name · source · suggestion을 그린다.

import { apiFetch } from "./api";

/** 줄 글 속 아이콘 자리 - name은 묶음 · 사전 이름(출력 언어), 없으면 null */
export interface IconToken {
  at: number;
  md5: string;
  name?: string | null;
}

export interface IconSuggestion {
  name: string;
  name_ko: string;
  name_en: string;
}

export interface BundleIcon {
  md5: string;
  count: number;
  /** 그림을 읽을 문서 - GET /documents/{id}/images/{md5} */
  document_id: number;
  /** 처음 나온 자리 둘("WI-QA-0201 › Chapter 1 › 1.1") */
  places: string[];
  name: string | null;
  source: "bundle" | "dictionary" | null;
  /** 이 묶음에서 붙인 이름 - 고치기 칸의 처음 값 */
  name_ko: string;
  name_en: string;
  suggestion: IconSuggestion | null;
}

export interface BundleIcons {
  unnamed: number;
  kinds: BundleIcon[];
  bundle_revision: number;
}

export interface IconNameInput {
  name_ko: string;
  name_en: string;
}

export function getBundleIcons(bundleId: number, signal?: AbortSignal): Promise<BundleIcons> {
  return apiFetch<BundleIcons>(`/bundles/${bundleId}/icons`, { signal });
}

/** 그 묶음에서 이 종류의 이름을 쓴다 - 둘 다 비우면 묶음 이름을 지운다(사전 이름이 다시 보인다). 응답은 판 전체 */
export function putBundleIconName(bundleId: number, md5: string, revision: number, input: IconNameInput): Promise<BundleIcons> {
  return apiFetch<BundleIcons>(`/bundles/${bundleId}/icons/${md5}`, {
    method: "PUT",
    body: JSON.stringify({ revision, ...input }),
  });
}

export function getDocumentImagePath(documentId: number, md5: string): string {
  return `/documents/${documentId}/images/${md5}`;
}

// --- 사전 관리 ---

export interface IconDictionaryEntry {
  md5: string;
  name_ko: string;
  name_en: string;
  origin: "template" | "admin";
  created_by: string;
  created_at: string;
}

export interface IconVariant {
  name_ko: string;
  name_en: string;
  bundles: number;
}

export interface IconCandidate {
  md5: string;
  /** template = 공식 템플릿의 작은 그림 씨앗, bundle = 묶음에서 붙인 이름 */
  origin: "template" | "bundle";
  name_ko: string;
  name_en: string;
  bundles: number;
  variants: IconVariant[];
}

/** 후보에서 뺀 종류(U-e) - Restore로 후보로 되돌린다 */
export interface IconDismissed {
  md5: string;
  origin: "template" | "bundle";
  name_ko: string;
  name_en: string;
  bundles: number;
  /** 뺀 사람 · 때 - 서버가 아는 것(묶음 후보)만, 템플릿 씨앗은 null */
  dismissed_by: string | null;
  dismissed_at: string | null;
}

export interface IconAdmin {
  dictionary: IconDictionaryEntry[];
  candidates: IconCandidate[];
  dismissed: IconDismissed[];
}

export function getAdminIcons(signal?: AbortSignal): Promise<IconAdmin> {
  return apiFetch<IconAdmin>("/admin/icons", { signal });
}

export function addDictionaryIcon(md5: string, input: IconNameInput): Promise<IconDictionaryEntry> {
  return apiFetch<IconDictionaryEntry>("/admin/icons", {
    method: "POST",
    body: JSON.stringify({ md5, ...input }),
  });
}

export function updateDictionaryIcon(md5: string, input: IconNameInput): Promise<IconDictionaryEntry> {
  return apiFetch<IconDictionaryEntry>(`/admin/icons/${md5}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteDictionaryIcon(md5: string): Promise<void> {
  return apiFetch<void>(`/admin/icons/${md5}`, { method: "DELETE" });
}

export function dismissIconCandidate(md5: string): Promise<void> {
  return apiFetch<void>(`/admin/icons/${md5}/dismiss`, { method: "POST" });
}

export function restoreIconCandidate(md5: string): Promise<void> {
  return apiFetch<void>(`/admin/icons/${md5}/restore`, { method: "POST" });
}

export function getAdminIconImagePath(md5: string): string {
  return `/admin/icons/${md5}/image`;
}
