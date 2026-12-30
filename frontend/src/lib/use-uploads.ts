// 업로드 저장소(lib/upload-store.ts)를 화면에 잇는 훅 둘 - Documents가 줄과 물음을 읽는 useUploads, 앱 틀이 어느 단계에서든 닫기를 묻고 남은 파일을 알리는 useUploadWatch.
"use client";

import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { showToast } from "@/components/ui/toast";

import type { SopDocument } from "./api-documents";
import { useI18n } from "./i18n";
import { useLeaveGuard } from "./leave-guard";
import { navigate } from "./nav-buffer";
import { getStageHref } from "./stages";
import { dropUploads, EMPTY_UPLOADS, hasPendingUploads, onUploadsLeft, openQuestion, readUploads, registerUploadPage, subscribeUploads, type UploadView, type WaitingFile } from "./upload-store";

interface UploadsPage {
  /** 올린 문서 - isStale이면 목록도 다시 읽는다 */
  onUploaded: (document: SopDocument, isStale: boolean) => void;
  /** 같은 번호 파일을 물을 차례다 - canAsk일 때만 한 번 */
  onQuestion: (waiting: WaitingFile) => void;
  /** 목록을 다 읽었고 다른 창이 없다 */
  canAsk: boolean;
  /** 묶음을 더는 열 수 없다(지워짐 · 구성원에서 빠짐) */
  isGone: boolean;
}

export function useUploads(bundleId: number, page: UploadsPage): UploadView {
  const view = useSyncExternalStore(subscribeUploads, () => readUploads(bundleId), () => EMPTY_UPLOADS);
  const handleUploaded = useEffectEvent(page.onUploaded);
  const ask = useEffectEvent((waiting: WaitingFile) => {
    if (openQuestion(bundleId, waiting.file.id)) page.onQuestion(waiting);
  });
  useEffect(() => registerUploadPage(bundleId, { onUploaded: (document, isStale) => handleUploaded(document, isStale) }), [bundleId]);
  const question = page.canAsk ? view.question : null;
  useEffect(() => {
    if (question !== null) ask(question);
  }, [question]);
  const { isGone } = page;
  useEffect(() => {
    if (isGone) dropUploads(bundleId);
  }, [isGone, bundleId]);
  return view;
}

/** missingBundleId - 지금 주소의 묶음을 열 수 없으면 그 id */
export function useUploadWatch(missingBundleId: number | null): void {
  const { t } = useI18n();
  // 새로고침 · 닫기에만 묻는다 - 앱 안에서 옮겨 가면 보내기가 이어진다
  useLeaveGuard(useSyncExternalStore(subscribeUploads, hasPendingUploads, () => false), null);
  const handleLeft = useEffectEvent((bundleId: number, count: number) =>
    showToast(t("documents.upload.left", { n: count }), "info", {
      scope: String(bundleId),
      action: { label: t("documents.upload.open"), run: () => navigate(getStageHref(bundleId, "documents")) },
    }),
  );
  useEffect(() => onUploadsLeft((bundleId, count) => handleLeft(bundleId, count)), []);
  useEffect(() => {
    if (missingBundleId !== null) dropUploads(missingBundleId);
  }, [missingBundleId]);
}
