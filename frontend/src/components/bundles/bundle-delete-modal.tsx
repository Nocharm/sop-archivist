// 묶음 지우기 확인 창 - 지워지는 것(서버가 센 문서 · 매핑 수)을 알리고, 묶음 제목을 그대로 쳐야 지우기 단추가 켜진다. 휴지통은 없다.
"use client";

import { Download, Trash2, X } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/modal";
import { MorphButton } from "@/components/ui/morph-button";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { deleteBundle, type Bundle } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { loadBundle, removeBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";
import { INPUT_FIELD } from "@/lib/ui-classes";
import { dropUploads } from "@/lib/upload-store";

interface BundleDeleteModalProps {
  bundle: Bundle;
  onClose: () => void;
  /** 지운 뒤 - 없으면 Bundle 목록으로 간다(목록에서 지울 때는 이미 목록이다) */
  onDeleted?: () => void;
}

export function BundleDeleteModal({ bundle, onClose, onDeleted }: BundleDeleteModalProps) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const canDelete = typed.trim() === bundle.title.trim() && !isBusy;

  const handleDelete = async () => {
    if (!canDelete) return;
    setIsBusy(true);
    try {
      await deleteBundle(bundle.id, bundle.revision);
    } catch (err) {
      // 다른 사람이 먼저 고쳤으면(409) 새 값을 받아 두고 창을 닫는다 - 지워지는 수가 바뀌었을 수 있어 다시 보고 정하게 한다
      if (err instanceof ApiError && err.status === 409) void loadBundle(bundle.id);
      showToast(humanizeApiError(err, t), "error");
      setIsBusy(false);
      onClose();
      return;
    }
    showToast(t("bundles.delete.done", { title: bundle.title }));
    if (onDeleted) onDeleted();
    else navigate("/", { immediate: true });
    dropUploads(bundle.id);
    removeBundle(bundle.id);
  };

  return (
    <Modal
      testId="bundle-delete-window"
      title={t("bundles.delete.title")}
      size="md"
      onClose={onClose}
      isBusy={isBusy}
      footer={
        <>
          <button type="button" className="btn" data-testid="bundle-delete-cancel" disabled={isBusy} onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <MorphButton icon={Trash2} label={t("bundles.delete.confirm")} tone="danger" revealLabel testId="bundle-delete-confirm" disabled={!canDelete} onClick={() => void handleDelete()} />
        </>
      }
    >
      <p className="text-[13px] leading-5 text-ink-2" data-testid="bundle-delete-summary">
        {t("bundles.delete.summary", { title: bundle.title, docs: bundle.n_documents, mappings: bundle.n_mappings })}
      </p>
      <div className="grid gap-1.5 rounded-md bg-sunken px-3 py-2.5 text-[13px] leading-5 text-ink-2">
        <span>{t("bundles.delete.exportFirst")}</span>
        <button type="button" className="btn h-[26px] w-fit px-3 text-xs" data-testid="bundle-delete-export" onClick={() => navigate(`/bundles/${bundle.id}/export`)}>
          <Download size={14} strokeWidth={1.5} aria-hidden />
          {t("bundles.delete.exportLink")}
        </button>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-semibold text-ink-2">{t("bundles.delete.typeLabel", { title: bundle.title })}</span>
        <input type="text" data-testid="bundle-delete-type" className={INPUT_FIELD} value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
      </label>
    </Modal>
  );
}
