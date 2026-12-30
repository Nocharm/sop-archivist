// 끌어 놓기 업로드 상자 - 한 칸(As-is · To-be)에 하나. 여러 파일을 고르거나 놓으면 그 이벤트 처리 안에서 바로 onPick을 부른다 -
// 받는 쪽이 같은 자리에서 모든 파일을 읽기 시작한다(착수 결정 K3, lib/upload-model.ts). 걸러 내지 않는다(.docx가 아니면 서버가 그 까닭으로 남긴다).
"use client";

import { FileUp } from "lucide-react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";

import type { DocSide } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";

export const DOCX_ACCEPT = ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** 파일을 끄는 것만 받는다 - 글자나 링크를 끄는 것은 그대로 둔다 */
function hasFiles(event: DragEvent<HTMLElement>): boolean {
  return event.dataTransfer.types.includes("Files");
}

export function UploadDropBox({ side, onPick }: { side: DocSide; onPick: (files: File[]) => void }) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) onPick(files);
    // 같은 파일을 다시 고를 수 있게 비운다 - 읽기는 위에서 이미 시작했다
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setIsOver(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onPick(files);
  }

  return (
    <div
      className="doc-drop"
      data-over={isOver || undefined}
      data-testid={`documents-drop-${side}`}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!isOver) setIsOver(true);
      }}
      onDragLeave={(event) => {
        // 상자 안 요소 사이를 넘을 때가 아니라 상자를 떠날 때만
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false);
      }}
      onDrop={handleDrop}
    >
      <FileUp size={18} strokeWidth={1.5} className="text-ink-3" aria-hidden />
      <span className="min-w-0 text-[13px] text-ink-2">{t("documents.drop.title")}</span>
      <span className="text-xs text-ink-3">{t("documents.drop.note")}</span>
      <span className="flex-1" />
      <button type="button" className="btn" data-testid={`documents-pick-${side}`} onClick={() => inputRef.current?.click()}>
        {t("documents.drop.pick")}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={DOCX_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid={`documents-file-${side}`}
        onChange={handleChange}
      />
    </div>
  );
}
