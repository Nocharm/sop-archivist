// 관리 > 템플릿 - 공식 SOP · WI · General 템플릿 올리기 · 목록 · 지우기(`reference.manage`, N5-R2). 종류마다 가장 최근 것을 쓴다.
// 자기 점검이 100점이 아니어도 저장되고, 빠진 항목을 줄과 알림에 보인다. 파일은 고르는 순간 읽어 두고 그 바이트로 보낸다(K3).
"use client";

import { FileStack, FileUp, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { MorphButton } from "@/components/ui/morph-button";
import { Truncate } from "@/components/ui/motion";
import { Select } from "@/components/ui/select";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { deleteTemplate, listAdminTemplates, TEMPLATE_KINDS, uploadTemplate, type AdminTemplate, type TemplateKind } from "@/lib/api-templates";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { formatSelfCheck, listMissingItems } from "@/lib/templates-admin-model";
import { useLoaded } from "@/lib/use-loaded";

const DOCX_ACCEPT = ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function TemplatesPanel() {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => listAdminTemplates(signal));
  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<TemplateKind>("SOP");
  const [isUploading, setIsUploading] = useState(false);
  // 올리거나 지우면 활성 표시가 바뀌므로 목록을 다시 읽는다(줄 수가 적다)
  const templates = loaded.data?.templates ?? null;

  async function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setIsUploading(true);
    try {
      const bytes = await file.arrayBuffer(); // 고른 자리에서 바로 읽는다(K3)
      const out = await uploadTemplate({ kind, bytes, fileName: file.name });
      const missing = listMissingItems(out, t);
      showToast(missing.length > 0 ? t("admin.templates.uploadedMissing", { items: missing.join(", ") }) : t("admin.templates.uploaded"));
      loaded.reload();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsUploading(false);
    }
  }

  async function remove(template: AdminTemplate) {
    try {
      await deleteTemplate(template.id);
      showToast(t("admin.templates.deleted"));
      loaded.reload();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    }
  }

  const columns: DataColumn<AdminTemplate>[] = [
    { key: "kind", header: t("admin.templates.kind"), nowrap: true, cell: (template) => t(`admin.templates.kind.${template.kind}`) },
    { key: "file", header: t("admin.templates.colFile"), card: "title", grow: true, minWidth: 200, cell: (template) => <Truncate text={template.file_name} /> },
    {
      key: "check",
      header: t("admin.templates.colCheck"),
      grow: true,
      minWidth: 180,
      cell: (template) => {
        const check = formatSelfCheck(template, t);
        return (
          <span className="grid" data-testid={`templates-row-${template.id}-check`} data-score={template.score ?? ""}>
            <span className="tabular-nums">{check.score}</span>
            {check.missing && <span className="text-xs text-warn">{check.missing}</span>}
          </span>
        );
      },
    },
    {
      key: "styles",
      header: t("admin.templates.colStyles"),
      nowrap: true,
      cell: (template) => t("admin.templates.styles", { styles: template.styles.length, images: template.small_images.length }),
    },
    {
      key: "by",
      header: t("admin.templates.colBy"),
      nowrap: true,
      cell: (template) => (
        <span className="grid text-xs">
          <span>{template.uploaded_by}</span>
          <span className="text-ink-3">{formatKst(template.uploaded_at)}</span>
        </span>
      ),
    },
    {
      key: "active",
      header: t("admin.templates.colActive"),
      nowrap: true,
      cell: (template) => (
        <span className={`pill ${template.active ? "active" : "muted"}`} data-testid={`templates-row-${template.id}-active`}>
          {t(template.active ? "admin.templates.active" : "admin.templates.older")}
        </span>
      ),
    },
    {
      key: "delete",
      header: "",
      nowrap: true,
      card: "actions",
      cell: (template) => (
        <MorphButton icon={Trash2} label={t("admin.templates.delete")} tone="danger" testId={`templates-row-${template.id}-delete`} onClick={() => void remove(template)} />
      ),
    },
  ];

  return (
    <section data-testid="templates-panel" className="space-y-4">
      <PanelTitle title={t("admin.tab.templates")} info={t("admin.templates.hint")} testId="templates-info" />
      <div className="flex flex-wrap items-center gap-2" data-testid="templates-upload">
        <Select<TemplateKind>
          testId="templates-kind"
          ariaLabel={t("admin.templates.kind")}
          size="sm"
          value={kind}
          options={TEMPLATE_KINDS.map((item) => ({ value: item, label: t(`admin.templates.kind.${item}`) }))}
          onChange={setKind}
        />
        <button type="button" className="btn" data-testid="templates-pick" disabled={isUploading} onClick={() => inputRef.current?.click()}>
          <FileUp size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.templates.pick")}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={DOCX_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          data-testid="templates-file"
          onChange={(event) => void handleChange(event)}
        />
      </div>
      {loaded.error !== null && (
        <InlineNotice testId="templates-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {templates !== null && templates.length === 0 && <EmptyState icon={FileStack} testId="templates-empty" title={t("admin.templates.empty")} body={t("admin.templates.emptyBody")} compact />}
      {(templates === null || templates.length > 0) && loaded.error === null && (
        <DataList view="table" rows={templates} columns={columns} getRowKey={(template) => template.id} testId="templates-table" rowTestId={(template) => `templates-row-${template.id}`} framed />
      )}
    </section>
  );
}
