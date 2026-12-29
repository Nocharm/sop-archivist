// 고친 파일로 바꾸기의 확인 창(사용자 결정 2026-12-29) - 남는 매핑 · 다시 확인할 문단 · 빠진 문단 · 새 문단을 서버가 센 수와 이름으로 먼저 보인다.
// 업로드 상자에 같은 번호의 문서를 놓았을 때도 같은 창이다 - 그때만 "새 문서로 올리기"가 함께 있다. 바꿀 수 없는 파일이면 까닭을 보이고 바꾸기만 막는다.
"use client";

import { FilePlus2, FileUp, TriangleAlert, X } from "lucide-react";

import { Modal } from "@/components/modal";
import type { ReplacePreview, SopDocument } from "@/lib/api-documents";
import { formatReplaceNames, formatReplaceRefusal } from "@/lib/document-model";
import { useI18n } from "@/lib/i18n";

interface ReplaceModalProps {
  document: SopDocument;
  fileName: string;
  /** 세는 중이면 null */
  preview: ReplacePreview | null;
  /** 세거나 쓰다 거절된 까닭 - 없으면 null */
  refusal: unknown;
  busy: boolean;
  onReplace: () => void;
  /** 새 문서로 올리기 - 업로드 상자에서 온 때만 */
  onUploadNew: (() => void) | null;
  onClose: () => void;
}

function CountRow({ label, n, note, isWarn = false, testId }: { label: string; n: number; note: string; isWarn?: boolean; testId: string }) {
  return (
    <div className="doc-rp-row" data-warn={isWarn && n > 0 ? "" : undefined} data-testid={testId}>
      <span>{label}</span>
      <b className="tabular-nums">{n}</b>
      {note !== "" && <small>{note}</small>}
    </div>
  );
}

export function ReplaceModal({ document, fileName, preview, refusal, busy, onReplace, onUploadNew, onClose }: ReplaceModalProps) {
  const { t } = useI18n();
  const warnings =
    preview === null
      ? []
      : [
          ...(preview.doc_no_differs !== null ? [t("documents.replace.otherNumber", { no: preview.doc_no_differs })] : []),
          ...(preview.is_mostly_different ? [t("documents.replace.mostlyDifferent")] : []),
        ];
  return (
    <Modal
      title={t("documents.replace.title")}
      size="md"
      testId="documents-replace"
      isBusy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" data-testid="documents-replace-cancel" disabled={busy} onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          {onUploadNew !== null && (
            <button type="button" className="btn" data-testid="documents-replace-new" disabled={busy} onClick={onUploadNew}>
              <FilePlus2 size={16} strokeWidth={1.5} aria-hidden />
              {t("documents.replace.uploadNew")}
            </button>
          )}
          <button type="button" className="btn pri" data-testid="documents-replace-confirm" disabled={busy || preview === null || refusal !== null} onClick={onReplace}>
            <FileUp size={16} strokeWidth={1.5} aria-hidden />
            {t("documents.replace.confirm")}
          </button>
        </>
      }
    >
      <dl className="doc-rp-files">
        <dt>{t("documents.replace.now")}</dt>
        <dd>{document.file_name}</dd>
        <dt>{t("documents.replace.next")}</dt>
        <dd data-testid="documents-replace-file">{fileName}</dd>
      </dl>
      {onUploadNew !== null && <p className="text-[13px] leading-5 text-ink-2" data-testid="documents-replace-same-number">{t("documents.replace.sameNumber", { no: document.doc_no })}</p>}
      {refusal !== null ? (
        <p className="text-[13px] leading-5 text-danger" role="alert" data-testid="documents-replace-refusal">{formatReplaceRefusal(refusal, t)}</p>
      ) : preview === null ? (
        <div className="grid gap-2" role="status" data-testid="documents-replace-counting">
          <p className="text-[13px] leading-5 text-ink-3">{t("documents.replace.counting")}</p>
          <span className="sk h-24" aria-hidden />
        </div>
      ) : (
        <>
          {warnings.map((text) => (
            <p key={text} className="doc-rp-warn" data-testid="documents-replace-warning">
              <TriangleAlert size={14} strokeWidth={1.5} aria-hidden />
              {text}
            </p>
          ))}
          <div className="doc-rp" data-testid="documents-replace-summary">
            <p>{t("documents.replace.body")}</p>
            <CountRow label={t("documents.replace.kept")} n={preview.mappings_kept} note={preview.paragraphs_renumbered > 0 ? t("documents.replace.renumbered", { n: preview.paragraphs_renumbered }) : ""} testId="documents-replace-kept" />
            <CountRow label={t("documents.replace.recheck")} n={preview.recheck} note={formatReplaceNames(preview.recheck_paragraphs, preview.recheck, t)} isWarn testId="documents-replace-recheck" />
            <CountRow
              label={t("documents.replace.removed")}
              n={preview.removed}
              note={[formatReplaceNames(preview.removed_paragraphs, preview.removed, t), preview.mappings_removed > 0 ? t("documents.replace.mappingsRemoved", { n: preview.mappings_removed }) : ""].filter((text) => text !== "").join(" - ")}
              isWarn
              testId="documents-replace-removed"
            />
            <CountRow label={t("documents.replace.added")} n={preview.added} note={formatReplaceNames(preview.added_paragraphs, preview.added, t)} testId="documents-replace-added" />
            <p>{t("documents.replace.keepsPrevious")}</p>
          </div>
        </>
      )}
    </Modal>
  );
}
