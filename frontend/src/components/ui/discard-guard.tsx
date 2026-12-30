// 글을 쓰는 창의 닫기 - 저장하지 않은 글이 있으면 닫기 전에 확인 창으로 한 번 묻는다(사용자 결정 2026-12-23). Esc · 바깥 누르기 · × · 취소가 모두 requestClose로 온다.
// 쓰는 쪽은 Modal의 onClose와 취소 단추에 requestClose를 걸고, Modal 뒤에 confirm을 그린다. 아이콘 이름 창은 몇 개인지 세어 묻는 제 글이 있어 따로다.
"use client";

import { useState, type ReactNode } from "react";

import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useI18n } from "@/lib/i18n";

export function useDiscardGuard(isDirty: boolean, onClose: () => void): { requestClose: () => void; confirm: ReactNode } {
  const { t } = useI18n();
  const [isAsking, setAsking] = useState(false);
  return {
    requestClose: () => (isDirty ? setAsking(true) : onClose()),
    confirm: isAsking && (
      <ConfirmModal
        title={t("discard.title")}
        summary={t("discard.body")}
        confirmLabel={t("discard.confirm")}
        danger
        testId="discard-text"
        onConfirm={onClose}
        onClose={() => setAsking(false)}
      />
    ),
  };
}
