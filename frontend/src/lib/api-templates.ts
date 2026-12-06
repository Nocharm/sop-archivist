// 공식 템플릿 관리 API(`reference.manage`, N5-R2) - 목록 · 올리기 · 지우기(docs/architecture/api-contract.md "공식 템플릿").

import { apiFetch } from "./api";

export const TEMPLATE_KINDS = ["SOP", "WI", "general"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export interface AdminTemplate {
  id: number;
  kind: TemplateKind;
  file_name: string;
  size_bytes: number;
  uploaded_by: string;
  uploaded_at: string;
  /** 그 종류에서 가장 최근 것 - 점수의 참고 값이 쓴다 */
  active: boolean;
  /** 자기 점검(문서 점수와 같은 항목) - General은 빈 객체 */
  checks: Record<string, boolean>;
  /** 자기 점검 점수 - General은 null */
  score: number | null;
  /** 템플릿 문단이 쓰는 사용자 정의 스타일 이름 */
  styles: string[];
  /** 두 변 모두 1cm 미만인 그림(종류마다 하나) - 아이콘 사전의 씨앗 */
  small_images: { md5: string; content_type: string }[];
}

export function listAdminTemplates(signal?: AbortSignal): Promise<{ templates: AdminTemplate[] }> {
  return apiFetch<{ templates: AdminTemplate[] }>("/admin/templates", { signal });
}

/** 읽어 둔 바이트를 원래 이름으로 보낸다(착수 결정 K3 - 고른 File을 다시 읽지 않는다) */
export function uploadTemplate(input: { kind: TemplateKind; bytes: ArrayBuffer; fileName: string }): Promise<AdminTemplate> {
  const form = new FormData();
  form.append("kind", input.kind);
  form.append("file", new Blob([input.bytes]), input.fileName);
  return apiFetch<AdminTemplate>("/admin/templates", { method: "POST", body: form });
}

export function deleteTemplate(templateId: number): Promise<void> {
  return apiFetch<void>(`/admin/templates/${templateId}`, { method: "DELETE" });
}
