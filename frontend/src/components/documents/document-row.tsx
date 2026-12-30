// 문서 줄 하나(사용자 결정 2026-12-11 Q4 · Q5) - 첫 줄은 번호 · 제목(넘치면 말줄임, 올리면 온 제목) · 줄 끝 단추, 둘째 줄은 파일 이름 · 경고 칩 · 템플릿 점수(N05, To-be만),
// 맨 아랫줄은 종류(To-be만) · 판 · 공장/기기 칸(N07) - 쉬는 줄에서도 마지막 줄이 비지 않게. 칸 폭과 상관없이 세 줄이다(components.css).
// 파일 이름은 늘 보인다(사용자 교정 2026-12-11). 부수 자료(Ready 칩 · 정상 템플릿 점수 · 빈 + Plant/+ Instrument · 출처 아이콘 · 빈 칸 자리표시)는 줄에 올리거나 초점이 있을 때만(.doc-quiet) - 자리는 지켜 줄 높이가 그대로다.
// 줄 끝에는 Assign에서 열기 · 원본 보기와 ⋯만 있고 나머지는 ⋯ 메뉴에 모은다(사용자 결정 2026-12-30, 두 쪽 같다 - lib/document-model.listRowActions · splitRowActions). 단추는 자리(.doc-act)를 지키고, 올린 단추만 떠서 왼쪽으로 펼쳐진다 - 옆 단추가 밀리지 않는다.
// 칸은 떠나거나 Enter를 누르면 저장한다(CommitInput). 고치지 않는 칸인 파일 이름은 그 문서를 연 Assign으로 가는 링크다.
// 받지 않았거나 실패한 파일은 까닭과 지우기만 보인다(Assign에서 열기는 꺼진 채).
"use client";

import { FileSpreadsheet, FileText, FileUp, History, ListTree, MoreHorizontal, RotateCw, Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Select } from "@/components/ui/select";
import { CommitInput } from "@/components/ui/commit-input";
import { Menu } from "@/components/ui/menu";
import { MorphButton } from "@/components/ui/morph-button";
import { Tooltip } from "@/components/ui/tooltip";
import { Truncate } from "@/components/ui/motion";
import { AxisCell } from "@/components/documents/axis-cell";
import { TemplateCell } from "@/components/documents/template-cell";
import type { AxisValue } from "@/lib/api-axis";
import { DOC_KINDS, DOC_NO_MAX, DOC_TITLE_MAX, DOC_VERSION_MAX, type DocKind, type DocumentUpdateInput, type SopDocument } from "@/lib/api-documents";
import { formatKst, formatKstShort } from "@/lib/datetime";
import { getReasonKey, getWarningChip, listRowActions, splitRowActions, type RowAction } from "@/lib/document-model";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";

/** 줄 안 칸 - 평소 테두리 없이 글처럼, 호버 · 포커스 때 칸으로(자리표시 색 · 쉬는 줄에서 감추기는 .doc-field) */
const FIELD = "doc-field h-7 min-w-0 rounded border border-transparent bg-transparent px-1.5 text-[13px] text-ink hover:border-line-2 focus:border-accent focus:outline-none disabled:hover:border-transparent";
const STATUS_TONE = { ready: "muted", rejected: "danger", failed: "danger" } as const;

interface DocumentRowProps {
  document: SopDocument;
  /** 이 문서를 연 Assign 주소(`?doc=`) - 읽은 문서에서만 간다 */
  assignHref: string;
  canWrite: boolean;
  /** 원본 · 문단 Excel을 여는가 - 구성원이거나 bundle.view(묶음의 can_read) */
  canRead: boolean;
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
  /** 고친 파일로 바꾸기(두 쪽) - 파일을 고른 뒤 남고 돌아올 수를 먼저 보인다 */
  onReplace: () => void;
  /** 이전 파일로 되돌리기 - 바꾼 문서만, 잃을 것을 먼저 묻는다 */
  onRevert: () => void;
}

interface RowActionView {
  icon: LucideIcon;
  label: string;
  tone?: "danger";
  disabled?: boolean;
  onClick: () => void;
}

/** 줄 끝의 ⋯ - 덜 쓰는 것을 모은 메뉴. 지우기는 줄을 긋고 맨 아래 */
function RowMenu({ rowId, actions, views }: { rowId: string; actions: readonly RowAction[]; views: Record<RowAction, RowActionView> }) {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Tooltip label={t("documents.more")}>
        <button ref={buttonRef} type="button" className="btn ghost icon doc-menu" aria-label={t("documents.more")} aria-haspopup="menu" aria-expanded={isOpen} data-testid={`${rowId}-more`} onClick={() => setOpen((open) => !open)}>
          <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
      {isOpen && (
        <Menu anchorRef={buttonRef} onClose={() => setOpen(false)} align="end" testId={`${rowId}-menu`} label={t("documents.more")}>
          {actions.map((action) => {
            const { icon: Icon, label, tone, onClick } = views[action];
            return (
              <div key={action} role="none">
                {tone === "danger" && <div className="menu-sep" role="separator" />}
                <button
                  type="button"
                  role="menuitem"
                  className={tone === "danger" ? "menu-item danger" : "menu-item"}
                  data-testid={`${rowId}-${action}`}
                  onClick={() => {
                    setOpen(false);
                    onClick();
                  }}
                >
                  <Icon size={15} strokeWidth={1.5} className={tone === "danger" ? undefined : "text-ink-3"} aria-hidden />
                  {label}
                </button>
              </div>
            );
          })}
        </Menu>
      )}
    </>
  );
}

export function DocumentRow({ document, assignHref, canWrite, canRead, axisValues, canManageAxis, onSave, onDelete, onParagraphExcel, onOriginal, onReread, onReplace, onRevert }: DocumentRowProps) {
  const { t } = useI18n();
  const id = document.id;
  const isReady = document.status === "ready";
  const reasonKey = getReasonKey(document);
  const { shown, more } = splitRowActions(listRowActions(document, canWrite, canRead));
  const views: Record<RowAction, RowActionView> = {
    "open-assign": { icon: ListTree, label: t("documents.openInAssign"), disabled: !isReady, onClick: () => navigate(assignHref) },
    original: { icon: FileText, label: t("original.open"), onClick: onOriginal },
    "paragraph-excel": { icon: FileSpreadsheet, label: t("documents.paragraphExcel"), onClick: onParagraphExcel },
    reread: { icon: RotateCw, label: t("documents.reread"), onClick: onReread },
    replace: { icon: FileUp, label: t("documents.replace"), onClick: onReplace },
    revert: { icon: History, label: t("documents.revert"), onClick: onRevert },
    delete: { icon: Trash2, label: t("documents.delete"), tone: "danger", onClick: onDelete },
  };
  const chips = document.warnings.flatMap((warning, index) => {
    const chip = getWarningChip(warning, t);
    return chip ? [{ ...chip, key: `${warning.kind}-${index}`, kind: warning.kind }] : [];
  });

  return (
    <li className="doc-row" data-testid={`documents-row-${id}`} data-status={document.status} data-ready={isReady ? "" : undefined}>
      <div className="doc-l1">
        {/* Ready는 늘 같은 말이라 낭독기에만 - 읽는 중 · 거절 · 실패만 보인다 */}
        <span className={`pill ${STATUS_TONE[document.status]} flex-none${isReady ? " sr-only" : ""}`} data-testid={`documents-row-${id}-status`}>
          {t(`documents.status.${document.status}`)}
        </span>
        {isReady ? (
          <>
            {/* 번호가 없으면 쉬는 줄에서 번호 자리에 "—" - 제목이 번호 칸 폭만큼 들여 써져 다른 줄과 어긋나 보이지 않게(극단 자료 점검 L4) */}
            <span className="doc-no-slot" data-empty={document.doc_no === "" ? "" : undefined}>
              <CommitInput
                value={document.doc_no}
                testId={`documents-row-${id}-number`}
                className={`${FIELD} doc-no font-mono`}
                placeholder={t("documents.col.number")}
                ariaLabel={t("documents.col.number")}
                maxLength={DOC_NO_MAX}
                disabled={!canWrite}
                onCommit={(doc_no) => onSave({ doc_no })}
              />
            </span>
            <Tooltip label={document.title} shrinks whenClipped>
              <CommitInput
                value={document.title}
                testId={`documents-row-${id}-title`}
                className={`${FIELD} doc-name w-full text-ellipsis`}
                placeholder={t("documents.col.title")}
                ariaLabel={t("documents.col.title")}
                maxLength={DOC_TITLE_MAX}
                disabled={!canWrite}
                clip
                onCommit={(title) => onSave({ title })}
              />
            </Tooltip>
          </>
        ) : (
          <span className="min-w-0 flex-1 text-xs text-danger" data-testid={`documents-row-${id}-reason`}>
            {reasonKey ? t(reasonKey) : ""}
          </span>
        )}
      </div>
      <div className="doc-file">
        {/* 경고 · 파일 이름 · 템플릿 점수 - 호버 때만 보이는 정상 점수를 끝에 두어 쉬는 줄에 빈 자리가 앞에 생기지 않게 */}
        {chips.map((chip) => (
          <Tooltip key={chip.key} label={chip.tip}>
            <span className="pill warn" tabIndex={0} data-testid={`documents-row-${id}-warning-${chip.kind}`}>
              <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
              {chip.label}
              {chip.count && <span className="tabular-nums">· {chip.count}</span>}
            </span>
          </Tooltip>
        ))}
        {isReady ? (
          <Link href={assignHref} className="doc-file-link min-w-0 max-w-full" data-testid={`documents-row-${id}-file-link`}>
            <Truncate text={document.file_name} className="min-w-0 max-w-full text-xs" testId={`documents-row-${id}-file`} revealOnFocus />
          </Link>
        ) : (
          <Truncate text={document.file_name} className="min-w-0 max-w-full text-xs text-ink-3" testId={`documents-row-${id}-file`} />
        )}
        {isReady && (document.recheck ?? 0) > 0 && (
          <Tooltip label={t("documents.replace.recheckTip", { n: document.recheck ?? 0 })}>
            <span className="pill warn" tabIndex={0} data-testid={`documents-row-${id}-recheck`}>
              Recheck <span className="tabular-nums">{document.recheck}</span>
            </span>
          </Tooltip>
        )}
        {isReady && document.previous && (
          <Tooltip label={t("documents.replace.whenTip", { name: document.previous.file_name, at: formatKst(document.previous.replaced_at), actor: document.previous.replaced_by })}>
            <span className="text-xs tabular-nums text-ink-3" tabIndex={0} data-testid={`documents-row-${id}-replaced`}>
              {t("documents.replace.when", { at: formatKstShort(document.previous.replaced_at) })}
            </span>
          </Tooltip>
        )}
        {isReady && document.side === "tobe" && <TemplateCell document={document} />}
      </div>
      {isReady && (
        <div className="doc-meta">
          {document.side === "tobe" && (
            <Select<DocKind>
              testId={`documents-row-${id}-kind`}
              ariaLabel={t("documents.col.kind")}
              size="sm"
              className="doc-kind-pick"
              value={document.kind}
              disabled={!canWrite}
              options={DOC_KINDS.map((kind) => ({ value: kind, label: t(`documents.kind.${kind}`) }))}
              onChange={(kind) => void onSave({ kind })}
            />
          )}
          {document.version !== "" && <span className="doc-ver-label" aria-hidden>Ver.</span>}
          <CommitInput
            value={document.version}
            testId={`documents-row-${id}-version`}
            className={`${FIELD} w-16 flex-none tabular-nums`}
            placeholder={t("documents.col.version")}
            ariaLabel={t("documents.col.version")}
            maxLength={DOC_VERSION_MAX}
            disabled={!canWrite}
            onCommit={(version) => onSave({ version })}
          />
        </div>
      )}
      <div className="doc-acts">
        {/* 올리면 단추만 떠서 이름이 펼쳐진다 - 자리(.doc-act)는 그대로 */}
        {shown.map((action) => (
          <span key={action} className="doc-act">
            <MorphButton {...views[action]} testId={`documents-row-${id}-${action}`} />
          </span>
        ))}
        {more.length > 0 && <RowMenu rowId={`documents-row-${id}`} actions={more} views={views} />}
      </div>
      {isReady && <AxisCell document={document} values={axisValues} canWrite={canWrite} canManage={canManageAxis} onSave={(change) => onSave(change)} />}
    </li>
  );
}
