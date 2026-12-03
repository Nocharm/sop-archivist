// 처리 중인 파일 한 줄 - 읽는 중 · 기다림 · 올리는 중은 쉬머 줄, 읽기 · 올리기가 거절되면 까닭과 닫기. 다 올라가면 문서 줄로 바뀐다.
"use client";

import { Loader2, X } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { formatFileSize, type UploadItem } from "@/lib/upload-model";

export function UploadRow({ item, onDismiss }: { item: UploadItem; onDismiss: () => void }) {
  const { t } = useI18n();
  const isError = item.state === "readError" || item.state === "sendError";
  const message = item.state === "readError" ? t("documents.state.readError") : item.state === "sendError" ? humanizeApiError(item.error, t) : t(`documents.state.${item.state}`);

  return (
    <li className="doc-row" data-testid={`documents-upload-${item.id}`} data-state={item.state}>
      <div className="flex min-w-0 items-center gap-2 px-1.5">
        {!isError && <Loader2 size={14} strokeWidth={1.5} className="flex-none animate-spin text-ink-3" aria-hidden />}
        <span className="min-w-0 truncate text-[13px] text-ink">{item.name}</span>
        <span className="flex-none text-xs tabular-nums text-ink-3">{formatFileSize(item.size)}</span>
        <span className="flex-1" />
        {isError && (
          <Tooltip label={t("documents.dismiss")}>
            <button type="button" className="btn ghost icon" aria-label={t("documents.dismiss")} data-testid={`documents-upload-${item.id}-dismiss`} onClick={onDismiss}>
              <X size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
        )}
      </div>
      <p className={`px-1.5 text-xs ${isError ? "text-danger" : "text-ink-3"}`} data-testid={`documents-upload-${item.id}-message`}>
        {message}
      </p>
      {!isError && <span className="sk mx-1.5 h-2" aria-hidden />}
    </li>
  );
}
