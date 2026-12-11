// Assign 연습 화면 - 실제 배정 화면(AssignBoard)을 연습 Bundle id로 그리고 그 위에 안내를 띄운다. 응답은 녹화(lib/practice/recording.json)에서 온다 -
// 서버에는 아무것도 남지 않는다. 녹화는 이 화면에서만 받는다(import()). 끝나면 온 Bundle의 Assign(`?from=`)으로, 없으면 목록으로.
"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { AssignBoard } from "@/components/assign/assign-board";
import { BundleStage } from "@/components/bundles/bundle-stage";
import { PracticeCoach } from "@/components/practice/practice-coach";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { LoadError } from "@/components/ui/load-error";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";
import type { Recording } from "@/lib/practice/player";
import { useLoaded } from "@/lib/use-loaded";
import { usePractice } from "@/lib/use-practice";
import { BundleIdContext } from "@/lib/use-route-bundle-id";

async function loadRecording(): Promise<Recording> {
  return (await import("@/lib/practice/recording.json")).default;
}

/** from은 온 Bundle의 id - 숫자가 아니면 목록으로 나간다 */
export function PracticeDesk({ from }: { from: string | null }) {
  const { t } = useI18n();
  const { data, error, reload } = useLoaded(loadRecording);
  const exitHref = from !== null && /^\d+$/.test(from) ? `/bundles/${from}/assign` : "/";
  if (data !== null) return <PracticeRun recording={data} exitHref={exitHref} />;
  if (error !== null) return <LoadError error={error} onRetry={reload} testId="practice" />;
  return (
    <div data-testid="practice-loading" className="flex items-center justify-center gap-2 py-12 text-ink-3">
      <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden />
      {t("common.loading")}
    </div>
  );
}

function PracticeRun({ recording, exitHref }: { recording: Recording; exitHref: string }) {
  const { t } = useI18n();
  const [isAsking, setAsking] = useState(false);
  const leave = () => navigate(exitHref);
  const { deskRef, coachRef, ...guide } = usePractice(recording, leave, () => setAsking(true));
  const { run, scene } = guide.place;
  // 다시 붙인 때의 장면만 시작 자리를 정한다 - 이어서 온 장면은 커서가 이미 거기 있다
  const [seat, setSeat] = useState({ run, cursor: guide.scene.cursor });
  if (seat.run !== run) setSeat({ run, cursor: guide.scene.cursor });
  return (
    <>
      <div ref={deskRef} className="h-full" data-testid="practice-desk" data-scene={scene}>
        <BundleIdContext.Provider value={recording.bundleId}>
          <BundleStage testId="practice" fill>
            <AssignBoard key={run} bundleId={recording.bundleId} start={{ paragraph: String(recording.targets[seat.cursor]), doc: null, tobe: null, tab: null }} />
          </BundleStage>
        </BundleIdContext.Provider>
      </div>
      <PracticeCoach guide={guide} coachRef={coachRef} onQuit={() => setAsking(true)} />
      {isAsking && (
        <ConfirmModal
          title={t("practice.quitTitle")}
          summary={t("practice.quitBody")}
          confirmLabel={t("practice.quit")}
          testId="practice-quit-ask"
          onConfirm={leave}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
