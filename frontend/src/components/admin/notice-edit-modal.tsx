// 관리 > 공지 - 새 공지 · 고치기 창. 초안(docs/notices)을 불러와 채우고, 본문은 Markdown으로 쓰고 미리 본다. 검사는 notices-admin-model, 서버가 다시 본다.
"use client";

import { Eye, FileDown, Loader2, PencilLine, Send, X } from "lucide-react";
import { useRef, useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { MarkdownView } from "@/components/ui/markdown-view";
import { Menu } from "@/components/ui/menu";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { createNotice, fetchNoticeDraft, listNoticeDrafts, updateNotice, type ManagedNotice, type NoticeInput } from "@/lib/api-notices";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { NOTICE_BODY_MAX, NOTICE_TITLE_MAX, shouldConfirmDraftOverwrite, validateNoticeForm } from "@/lib/notices-admin-model";
import { getNoticeLang } from "@/lib/notices-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";

function readInitialForm(notice: ManagedNotice | null): NoticeInput {
  if (notice === null) {
    // 시작 기본값은 오늘(KST) - 브라우저 시간대와 상관없이
    return { title: "", body_md: "", importance: "normal", start_date: formatKst(new Date().toISOString()).slice(0, 10), end_date: null, draft_file: null };
  }
  const { title, body_md, importance, start_date, end_date, draft_file } = notice;
  return { title, body_md, importance, start_date, end_date, draft_file };
}

interface NoticeEditModalProps {
  /** null이면 새 공지 */
  notice: ManagedNotice | null;
  onClose: () => void;
  onSaved: () => void;
}

export function NoticeEditModal({ notice, onClose, onSaved }: NoticeEditModalProps) {
  const { t } = useI18n();
  const [form, setForm] = useState<NoticeInput>(() => readInitialForm(notice));
  // 견줄 글 - 불러온 초안은 파일에 있으니 고치기 전에는 쓰던 글이 아니다
  const [base, setBase] = useState<Pick<NoticeInput, "title" | "body_md">>(form);
  const guard = useDiscardGuard(form.title !== base.title || form.body_md !== base.body_md, onClose);
  const [isPreview, setIsPreview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<string | null>(null);
  const loadRef = useRef<HTMLButtonElement>(null);
  // 메뉴를 열 때마다 다시 받는다 - 다른 사람이 방금 올린 초안의 Posted가 맞게
  const [menuCount, setMenuCount] = useState(0);
  const drafts = useLoaded(() => listNoticeDrafts(), isMenuOpen ? String(menuCount) : null);
  const error = validateNoticeForm(form);
  // 빈 제목은 처음 상태라 글로 알리지 않는다(Post만 꺼진다)
  const shownError = error === "title_empty" ? null : error;

  const openMenu = () => {
    setMenuCount((count) => count + 1);
    setIsMenuOpen(true);
  };

  const applyDraft = async (file: string) => {
    setPendingDraft(null);
    try {
      const draft = await fetchNoticeDraft(file);
      setForm((prev) => ({ ...prev, title: draft.title, body_md: draft.body_md, draft_file: draft.file }));
      setBase({ title: draft.title, body_md: draft.body_md });
    } catch (caught) {
      showToast(humanizeApiError(caught, t), "error");
    }
  };

  const pickDraft = (file: string) => {
    setIsMenuOpen(false);
    if (shouldConfirmDraftOverwrite(form)) setPendingDraft(file);
    else void applyDraft(file);
  };

  const handleSave = async () => {
    if (error !== null || isSaving) return;
    setIsSaving(true);
    try {
      const input = { ...form, title: form.title.trim() };
      if (notice === null) await createNotice(input);
      else await updateNotice(notice.id, input);
      showToast(notice === null ? t("admin.notices.posted") : t("common.saved"));
      onSaved();
    } catch (caught) {
      showToast(humanizeApiError(caught, t), "error");
      setIsSaving(false);
    }
  };

  return (
    <>
      <Modal
        title={notice === null ? t("admin.notices.modal.new") : t("admin.notices.modal.edit")}
        testId="notice-edit-modal"
        size="lg"
        isBusy={isSaving}
        onClose={guard.requestClose}
        footer={
          <>
            <button type="button" className={BUTTON_SECONDARY} disabled={isSaving} onClick={guard.requestClose}>
              <X size={16} strokeWidth={1.5} aria-hidden />
              {t("common.cancel")}
            </button>
            <button type="button" className={BUTTON_PRIMARY} data-testid="notice-save" disabled={error !== null || isSaving} onClick={() => void handleSave()}>
              {isSaving ? <Loader2 size={15} strokeWidth={1.5} className="animate-spin" aria-hidden /> : <Send size={15} strokeWidth={1.5} aria-hidden />}
              {notice === null ? t("admin.notices.post") : t("admin.notices.save")}
            </button>
          </>
        }
      >
        <div className="flex items-center justify-end gap-2">
          <button ref={loadRef} type="button" className={BUTTON_SECONDARY} data-testid="notice-load" aria-haspopup="menu" aria-expanded={isMenuOpen} onClick={openMenu}>
            <FileDown size={15} strokeWidth={1.5} aria-hidden />
            {t("admin.notices.load")}
          </button>
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink-2">{t("admin.notices.field.title")}</span>
          <input
            className={INPUT_FIELD}
            data-testid="notice-title"
            value={form.title}
            maxLength={NOTICE_TITLE_MAX + 50}
            autoFocus
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
        </label>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink-2">{t("admin.notices.field.body")}</span>
            <button type="button" className="btn ghost" data-testid="notice-preview" aria-pressed={isPreview} onClick={() => setIsPreview((prev) => !prev)}>
              {isPreview ? <PencilLine size={14} strokeWidth={1.5} aria-hidden /> : <Eye size={14} strokeWidth={1.5} aria-hidden />}
              {isPreview ? t("admin.notices.write") : t("admin.notices.preview")}
            </button>
          </div>
          {isPreview ? (
            <div className="max-h-80 min-h-40 overflow-auto rounded-md border border-line px-3 py-2">
              <MarkdownView source={form.body_md} className="md-notice" openAppLinksInNewTab lang={getNoticeLang(form.body_md)} testId="notice-preview-body" />
            </div>
          ) : (
            <textarea
              className={`${INPUT_FIELD} h-64 py-1.5 font-mono text-xs`}
              data-testid="notice-body-input"
              aria-label={t("admin.notices.field.body")}
              value={form.body_md}
              onChange={(event) => setForm({ ...form, body_md: event.target.value })}
            />
          )}
          <span className="block text-right text-xs tabular-nums text-ink-3" data-testid="notice-body-count">
            {form.body_md.length.toLocaleString()} / {NOTICE_BODY_MAX.toLocaleString()}
          </span>
        </div>
        <div className="space-y-0.5">
          <Checkbox
            checked={form.importance === "important"}
            testId="notice-important"
            label={t("admin.notices.important")}
            onChange={(checked) => setForm({ ...form, importance: checked ? "important" : "normal" })}
          />
          <span className="block pl-6 text-xs text-ink-3">{t("admin.notices.importantHint")}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("admin.notices.field.start")}</span>
            <input type="date" className={INPUT_FIELD} data-testid="notice-start" value={form.start_date} required onChange={(event) => event.target.value !== "" && setForm({ ...form, start_date: event.target.value })} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("admin.notices.field.end")}</span>
            <input type="date" className={INPUT_FIELD} data-testid="notice-end" value={form.end_date ?? ""} onChange={(event) => setForm({ ...form, end_date: event.target.value === "" ? null : event.target.value })} />
            <span className="block text-xs text-ink-3">{t("admin.notices.field.endHint")}</span>
          </label>
        </div>
        {shownError !== null && (
          <InlineNotice testId="notice-form-error" tone="error">
            {t(`admin.notices.error.${shownError}`)}
          </InlineNotice>
        )}
      </Modal>

      {isMenuOpen && (
        <Menu anchorRef={loadRef} onClose={() => setIsMenuOpen(false)} testId="notice-draft-menu" align="end" label={t("admin.notices.load")}>
          {drafts.data === null && drafts.error === null && (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-ink-3">
              <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden />
            </div>
          )}
          {drafts.error !== null && <div className="px-3 py-2 text-sm text-ink-2">{humanizeApiError(drafts.error, t)}</div>}
          {drafts.data !== null && drafts.data.length === 0 && (
            <div className="px-3 py-2 text-sm text-ink-3" data-testid="notice-no-drafts">
              {t("admin.notices.noDrafts")}
            </div>
          )}
          {drafts.data?.map((item) => (
            <button key={item.file} type="button" role="menuitem" className="menu-item" data-testid={`notice-draft-${item.file}`} onClick={() => pickDraft(item.file)}>
              <span className="grid min-w-0 text-left">
                <span className="truncate">{item.title || item.file}</span>
                <span className="truncate font-mono text-xs text-ink-3">{item.file}</span>
              </span>
              {item.posted && <span className="ml-auto shrink-0 text-xs text-ink-3">{t("admin.notices.draftPosted")}</span>}
            </button>
          ))}
        </Menu>
      )}

      {pendingDraft !== null && (
        <ConfirmModal
          title={t("admin.notices.overwriteTitle")}
          target={pendingDraft}
          summary={t("admin.notices.overwriteBody")}
          confirmLabel={t("admin.notices.overwriteConfirm")}
          confirmIcon={FileDown}
          testId="notice-overwrite"
          onConfirm={() => void applyDraft(pendingDraft)}
          onClose={() => setPendingDraft(null)}
        />
      )}
      {guard.confirm}
    </>
  );
}
