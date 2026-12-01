// 짝 맺기 따르기 창(F2-R2 · R6) - 이미 다른 곳으로 보낸 한/영 두 문장을 짝으로 맺을 때 어느 쪽 이음을 따를지 묻는다. KO 따르기 · EN 따르기 · 둘 다 · 취소.
// 고를 수 있는 것은 서버가 알린다(409 pair_fates_differ follow_options) - '둘 다'는 짝이 새 문서 둘에 가는 중복 배정이라 사유를 받는다.
"use client";

import { Link2, X } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/modal";
import type { PairFollow, PairFollowChoice } from "@/lib/api-sop";
import { useI18n } from "@/lib/i18n";
import { PAIR_FOLLOWS } from "@/lib/pair-follow-model";

const REASON_MAX_LENGTH = 2000; // 서버 PairIn.reason 상한

interface PairFollowModalProps {
  /** 고를 수 있는 따르기 - 없는 것은 꺼진 채 보인다 */
  options: readonly PairFollow[];
  onPick: (choice: PairFollowChoice) => void;
  onClose: () => void;
}

export function PairFollowModal({ options, onPick, onClose }: PairFollowModalProps) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const testId = "assign-pair-follow";
  const canBoth = options.includes("both");
  return (
    <Modal
      title={t("assign.pairFollow.title")}
      onClose={onClose}
      testId={testId}
      size="sm"
      footer={
        <button type="button" className="btn" data-testid={`${testId}-cancel`} onClick={onClose}>
          <X size={16} strokeWidth={1.5} aria-hidden />
          {t("common.cancel")}
        </button>
      }
    >
      <p className="text-[13px] leading-5 text-ink-2">{t("assign.pairFollow.body")}</p>
      <div className="grid gap-2">
        {PAIR_FOLLOWS.filter((follow) => follow !== "both").map((follow) => (
          <button
            key={follow}
            type="button"
            className="btn justify-start"
            data-testid={`${testId}-${follow}`}
            disabled={!options.includes(follow)}
            onClick={() => onPick({ follow })}
          >
            <Link2 size={16} strokeWidth={1.5} aria-hidden />
            {t(`assign.pairFollow.${follow}`)}
          </button>
        ))}
        <div className="grid gap-1.5 rounded-md bg-sunken px-3 py-2.5">
          <label className="grid gap-1 text-xs text-ink-3">
            {t("assign.duplicateReason")}
            <input
              className="input h-8 text-[13px] text-ink"
              value={reason}
              maxLength={REASON_MAX_LENGTH}
              disabled={!canBoth}
              data-testid={`${testId}-reason`}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn justify-start"
            data-testid={`${testId}-both`}
            disabled={!canBoth || reason.trim() === ""}
            onClick={() => onPick({ follow: "both", reason: reason.trim() })}
          >
            <Link2 size={16} strokeWidth={1.5} aria-hidden />
            {t("assign.pairFollow.both")}
          </button>
          {!canBoth && <p className="text-xs text-ink-3">{t("assign.pairFollow.bothBlocked")}</p>}
        </div>
      </div>
    </Modal>
  );
}
