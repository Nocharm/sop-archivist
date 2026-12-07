// Preview 판 하나의 머리(30px, 시안 3-4 .pnh) - 판 이름(As-is · To-be) · 문서 이름 · 짚은 번호 알약 · 받기(원본 파일, As-is 판 - 사용자 요청 2026-12-07) · ⤢(그 판만 크게) / ⬒(위아래로) 이것만.
// To-be 판은 원본에서 섹션을 못 찾았을 때 알약 앞에 흐린 한마디를 더한다(U7).
"use client";

import { Download, Maximize2, Rows2 } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";

interface PreviewPaneHeadProps {
  /** 판 이름 - As-is · To-be(화면 언어와 상관없이 영어) */
  label: string;
  /** 문서 번호(없으면 제목) - 짚은 것이 없으면 "" */
  doc: string;
  /** 문서 이름 칸의 testid - 스모크가 읽는다 */
  docTestId: string;
  /** 짚은 번호(As-is 7.2.1 · To-be 1.2 ← 7.2.1) - 없으면 알약이 없다 */
  point: string | null;
  /** To-be 판의 알약은 파랑(보낸 곳 · 가리킨 추천) */
  isAccent?: boolean;
  /** 흐린 한마디(원본에서 섹션을 못 찾음) - 없으면 null */
  note?: string | null;
  /** 이 판만 보이는 중 - 단추가 ⬒(위아래로)다 */
  isSingle: boolean;
  onToggle: () => void;
  /** 그 판의 원본 파일 받기 - 없으면 단추가 없다 */
  onDownload?: () => void;
  testId: string;
}

export function PreviewPaneHead({ label, doc, docTestId, point, isAccent = false, note = null, isSingle, onToggle, onDownload, testId }: PreviewPaneHeadProps) {
  const { t } = useI18n();
  const toggleLabel = t(isSingle ? "assign.preview.both" : "assign.preview.only");
  const Icon = isSingle ? Rows2 : Maximize2;
  return (
    <header className="asg-pvhead">
      <b className="flex-none">{label}</b>
      <span className="asg-pvhead-doc" data-testid={docTestId}>
        {doc}
      </span>
      <span className="flex-1" />
      {note !== null && (
        <span className="asg-pvhead-note" data-testid={`${testId}-note`}>
          {note}
        </span>
      )}
      {point !== null && (
        <span className={isAccent ? "pill active asg-pvhead-pill" : "pill quiet asg-pvhead-pill"} data-testid={`${testId}-point`}>
          {point}
        </span>
      )}
      {onDownload !== undefined && (
        <Tooltip align="end" label={t("original.download")}>
          <button type="button" className="asg-pvhead-btn" aria-label={t("original.download")} data-testid={`${testId}-download`} onClick={onDownload}>
            <Download size={13} strokeWidth={1.75} aria-hidden />
          </button>
        </Tooltip>
      )}
      <Tooltip align="end" label={toggleLabel}>
        <button type="button" className="asg-pvhead-btn" aria-label={toggleLabel} data-testid={`${testId}-toggle`} onClick={onToggle}>
          <Icon size={13} strokeWidth={1.75} aria-hidden />
        </button>
      </Tooltip>
    </header>
  );
}
