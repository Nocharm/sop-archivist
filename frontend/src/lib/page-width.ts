// 경로별 본문 폭 상한 - tokens.css --page-max(default 1280)·--page-max-wide(1600)·--page-max-desk(2560, Assign - 옆 여백 없이 창을 채우고 거기서 멈춘다). 표·카드 목록과 칸 셋 화면은 넓게, 읽는 글(계정·설명서)은 1280
import { parseBundlePath, type StageKey } from "@/lib/stages";

export type PageWidth = "default" | "wide" | "desk";

const WIDE_STAGES: ReadonlySet<StageKey> = new Set(["documents", "export"]);

export function getPageWidth(pathname: string): PageWidth {
  if (pathname === "/" || pathname === "/admin" || pathname.startsWith("/admin/")) return "wide";
  if (pathname === "/practice") return "desk";
  const inBundle = parseBundlePath(pathname);
  if (inBundle?.stage === "assign") return "desk";
  if (inBundle?.stage && WIDE_STAGES.has(inBundle.stage)) return "wide";
  return "default";
}
