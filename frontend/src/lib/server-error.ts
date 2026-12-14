// 서버 오류(5xx) 알림 - 요청 번호(X-Request-Id)를 보여 주고 행동 하나: 피드백 주소가 있으면 번호를 복사해 피드백 쪽을 열고, 없으면 번호만 복사한다.
// 계약: docs/architecture/api-contract.md 공통(X-Request-Id), 결정은 제품 명세 §2.3 사용 현황 U7 - 운영자는 이 번호로 서버 로그와 Usage 오류 목록을 찾는다.
import { ACTION_TOAST_MS, showToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import { translateNow } from "@/lib/i18n";

/** 폴링 경로 - 몇 초마다 다시 부르니 실패마다 알림을 띄우면 화면이 덮인다.
 *  AI 연결 테스트 - 상류 실패(502)가 곧 그 단추의 답이고 관리 AI 탭이 그 자리에 보인다(알림이 겹치면 서버 고장처럼 읽힌다) */
export const QUIET_ERROR_PATHS = ["/ai/jobs/recent", "/admin/ai/ping", "/admin/ai/embed-ping"];

// /api/me의 feedback_url - 세션이 me를 받을 때 넣는다(SessionProvider 한 곳)
let feedbackUrl = "";

export function setFeedbackUrl(url: string): void {
  feedbackUrl = url;
}

// 서버가 기능이 꺼졌거나 설정되지 않았음을 알리는 답(backend의 503은 모두 이 뜻 - AI · HR 동기화 · 임베딩) - 오류가 아니다
const OFF_STATUS = 503;

export function shouldReportServerError(status: number, path: string): boolean {
  if (status < 500 || status === OFF_STATUS) return false;
  const bare = path.split("?")[0];
  return !QUIET_ERROR_PATHS.includes(bare);
}

export function reportServerError(requestId: string): void {
  const url = feedbackUrl;
  const run = (): void => {
    void copyText(requestId).then((copied) => {
      if (copied) showToast(translateNow("serverError.copied", { ref: requestId }), "ok");
    });
    if (url) window.open(url, "_blank", "noopener");
  };
  showToast(translateNow("serverError.toast", { ref: requestId }), "error", {
    action: { label: translateNow(url ? "serverError.copyAndSend" : "serverError.copyRef"), run },
    durationMs: ACTION_TOAST_MS,
  });
}
