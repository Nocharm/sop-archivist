// 문서 줄 하나 - 상태 칩 · 번호 · 판 · 종류(To-be만) · 줄 끝 단추(두 쪽 같다 - lib/document-model.listRowActions), 제목, 파일 이름과 경고 칩 · 템플릿 점수(N05, To-be만) · 공장/기기 칸(N07).
// 칸은 떠나거나 Enter를 누르면 저장한다(CommitInput). 고치지 않는 칸인 파일 이름은 그 문서를 연 Assign으로 가는 링크다.
// 받지 않았거나 실패한 파일은 까닭과 지우기만 보인다(Assign에서 열기는 꺼진 채).
// 틀(D27): 문서(.doc-main) | Plant | Instrument(.doc-axis, 열 폭 고정) | 줄 끝 단추(.doc-acts) - 좁은 칸에서는 Plant · Instrument가 아래 줄이다(components.css).
"use client";

import { FileSpreadsheet, FileText, ListTree, RotateCw, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { Select } from "@/components/ui/select";
import { CommitInput } from "@/components/ui/commit-input";
import { MorphButton } from "@/components/ui/morph-button";
import { Tooltip } from "@/components/ui/tooltip";
import { Truncate } from "@/components/ui/motion";
import { AxisCell } from "@/components/documents/axis-cell";
import { TemplateCell } from "@/components/documents/template-cell";
import type { AxisValue } from "@/lib/api-axis";
import { DOC_KINDS, DOC_NO_MAX, DOC_TITLE_MAX, DOC_VERSION_MAX, type DocKind, type DocumentUpdateInput, type SopDocument } from "@/lib/api-documents";
import { getReasonKey, getWarningChip, listRowActions } from "@/lib/document-model";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";

/** 줄 안 칸 - 평소 테두리 없이 글처럼, 호버 · 포커스 때 칸으로 */
const FIELD = "h-7 min-w-0 rounded border border-transparent bg-transparent px-1.5 text-[13px] text-ink placeholder:text-ink-4 hover:border-line-2 focus:border-accent focus:outline-none disabled:hover:border-transparent";
const STATUS_TONE = { ready: "muted", rejected: "danger", failed: "danger" } as const;

interface DocumentRowProps {
  document: SopDocument;
  /** 이 문서를 연 Assign 주소(`?doc=`) - 읽은 문서에서만 간다 */
  assignHref: string;
  canWrite: boolean;
  /** 공장 · 기기 고르는 목록 - 아직 읽지 못했으면 null */
  axisValues: readonly AxisValue[] | null;
  /** `reference.manage` - 목록에 없는 날값을 목록에 더하러 갈 수 있다 */
  canManageAxis: boolean;
  /** 저장이 거절되면 false - 칸이 저장된 값으로 돌아간다 */
  onSave: (change: Omit<DocumentUpdateInput, "revision">) => Promise<boolean>;
  onDelete: () => void;
  /** 문단 Excel 받기(줄마다 한 줄, 문단 차례 - 두 쪽 같은 열) */
  onParagraphExcel: () => void;
  /** 원본 보기(올린 파일을 종이 모양으로) - 원문 파일이라 서버도 구성원이 아니면 404 */
  onOriginal: () => void;
  /** 다시 읽기(두 쪽) - 저장된 추출로 다시 파싱한다, 지워지는 수를 먼저 묻는다 */
  onReread: () => void;
}

export function DocumentRow({ document, assignHref, canWrite, axisValues, canManageAxis, onSave, onDelete, onParagraphExcel, onOriginal, onReread }: DocumentRowProps) {
  const { t } = useI18n();
  const id = document.id;
  const isReady = document.status === "ready";
  const reasonKey = getReasonKey(document);
  const actions = new Set(listRowActions(document, canWrite));
  const chips = document.warnings.flatMap((warning, index) => {
    const chip = getWarningChip(warning, t);
    return chip ? [{ ...chip, key: `${warning.kind}-${index}`, kind: warning.kind }] : [];
  });

  return (
    <li className="doc-row" data-testid={`documents-row-${id}`} data-status={document.status} data-ready={isReady ? "" : undefined}>
      <div className="doc-main">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`pill ${STATUS_TONE[document.status]} flex-none`} data-testid={`documents-row-${id}-status`}>
            {t(`documents.status.${document.status}`)}
          </span>
          {isReady ? (
            <>
              <CommitInput
                value={document.doc_no}
                testId={`documents-row-${id}-number`}
                className={`${FIELD} w-36 font-mono`}
                placeholder={t("documents.col.number")}
                ariaLabel={t("documents.col.number")}
                maxLength={DOC_NO_MAX}
                disabled={!canWrite}
                onCommit={(doc_no) => onSave({ doc_no })}
              />
              <CommitInput
                value={document.version}
                testId={`documents-row-${id}-version`}
                className={`${FIELD} w-16 tabular-nums`}
                placeholder={t("documents.col.version")}
                ariaLabel={t("documents.col.version")}
                maxLength={DOC_VERSION_MAX}
                disabled={!canWrite}
                onCommit={(version) => onSave({ version })}
              />
              {document.side === "tobe" && (
                <Select<DocKind>
                  testId={`documents-row-${id}-kind`}
                  ariaLabel={t("documents.col.kind")}
                  size="sm"
                  className="flex-none"
                  value={document.kind}
                  disabled={!canWrite}
                  options={DOC_KINDS.map((kind) => ({ value: kind, label: t(`documents.kind.${kind}`) }))}
                  onChange={(kind) => void onSave({ kind })}
                />
              )}
            </>
          ) : (
            <span className="min-w-0 flex-1 text-xs text-danger" data-testid={`documents-row-${id}-reason`}>
              {reasonKey ? t(reasonKey) : ""}
            </span>
          )}
        </div>
        {isReady && (
          <CommitInput
            value={document.title}
            testId={`documents-row-${id}-title`}
            className={`${FIELD} w-full`}
            placeholder={t("documents.col.title")}
            ariaLabel={t("documents.col.title")}
            maxLength={DOC_TITLE_MAX}
            disabled={!canWrite}
            onCommit={(title) => onSave({ title })}
          />
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-1.5">
          {isReady ? (
            <Link href={assignHref} className="doc-file-link min-w-0 max-w-full" data-testid={`documents-row-${id}-file-link`}>
              <Truncate text={document.file_name} className="min-w-0 max-w-full text-xs" testId={`documents-row-${id}-file`} revealOnFocus />
            </Link>
          ) : (
            <Truncate text={document.file_name} className="min-w-0 max-w-full text-xs text-ink-3" testId={`documents-row-${id}-file`} />
          )}
          {chips.map((chip) => (
            <Tooltip key={chip.key} label={chip.tip}>
              <span className="pill warn" tabIndex={0} data-testid={`documents-row-${id}-warning-${chip.kind}`}>
                <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
                {chip.label}
                {chip.count && <span className="tabular-nums">· {chip.count}</span>}
              </span>
            </Tooltip>
          ))}
          {isReady && document.side === "tobe" && <TemplateCell document={document} />}
        </div>
      </div>
      <div className="doc-acts">
        {/* 줄 끝 단추 - 문서로 가는 것(Assign에서 열기 · 원본 보기)이 앞, 받기 · 지우기가 뒤 */}
        {actions.has("open-assign") && (
          <MorphButton icon={ListTree} label={t("documents.openInAssign")} testId={`documents-row-${id}-open-assign`} disabled={!isReady} onClick={() => navigate(assignHref)} />
        )}
        {actions.has("original") && <MorphButton icon={FileText} label={t("original.open")} testId={`documents-row-${id}-original`} onClick={onOriginal} />}
        {actions.has("paragraph-excel") && (
          <MorphButton icon={FileSpreadsheet} label={t("documents.paragraphExcel")} testId={`documents-row-${id}-paragraph-excel`} onClick={onParagraphExcel} />
        )}
        {actions.has("reread") && <MorphButton icon={RotateCw} label={t("documents.reread")} testId={`documents-row-${id}-reread`} onClick={onReread} />}
        {actions.has("delete") && <MorphButton icon={Trash2} label={t("documents.delete")} tone="danger" testId={`documents-row-${id}-delete`} onClick={onDelete} />}
      </div>
      {isReady && <AxisCell document={document} values={axisValues} canWrite={canWrite} canManage={canManageAxis} onSave={(change) => onSave(change)} />}
    </li>
  );
}
