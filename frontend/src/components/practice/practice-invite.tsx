// Assign에 처음 들어온 사람에게 연습을 한 번 권하는 창 - 어느 쪽을 골라도 이 브라우저에서는 다시 뜨지 않는다(lib/practice-prefs.ts). 다시 보기는 Assign 도움말의 단추다.
"use client";

import { Play } from "lucide-react";

import { Modal } from "@/components/modal";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";
import { getPracticeHref, markPracticeSeen, usePracticeSeen } from "@/lib/practice-prefs";

export function PracticeInvite({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  if (usePracticeSeen()) return null;
  const start = () => {
    markPracticeSeen();
    navigate(getPracticeHref(bundleId), { immediate: true }); // 창에서 이미 골랐다
  };
  return (
    <Modal
      title={t("practice.inviteTitle")}
      onClose={markPracticeSeen}
      testId="practice-invite"
      size="sm"
      footer={
        <>
          <button type="button" className="btn" data-testid="practice-invite-later" onClick={markPracticeSeen}>
            {t("practice.inviteLater")}
          </button>
          <button type="button" className="btn pri" data-testid="practice-invite-start" onClick={start}>
            <Play size={16} strokeWidth={1.5} aria-hidden />
            {t("practice.title")}
          </button>
        </>
      }
    >
      <p className="text-ink-2">{t("practice.inviteBody")}</p>
      <p className="text-xs text-ink-3">{t("practice.inviteAgain")}</p>
    </Modal>
  );
}
