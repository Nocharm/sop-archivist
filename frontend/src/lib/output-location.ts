// 결과물 A 옛 위치 표기(파싱 자리) - Excel Tracking 시트의 Location 칸(backend sheet_model._format_location)과 같은 글을 화면에도 쓴다.
// Excel 첫 시트(Restructuring)에는 이 값이 없다 - 거기는 사람이 문서에서 찾는 Step No.다(F11).
// 자리 이름(place)은 서버가 라벨 언어로 지어 보낸다 - 여기서는 이어 붙이기만 한다. 규칙을 바꾸면 두 곳을 함께 고친다.
import type { OutputLocation } from "./api-sop";

/** 위치 조각(§ · 자리 · 쪽) - 빈 조각은 빼고, 추정 쪽 번호는 "~p." */
export function listOutputLocationPieces(location: OutputLocation): string[] {
  const pieces = location.section ? [`§${location.section}`] : [];
  if (location.place) pieces.push(location.place);
  if (location.page !== null) pieces.push(location.page_basis === "estimated" ? `~p. ${location.page}` : `p. ${location.page}`);
  return pieces;
}

/** "§5 · Paragraph · p. 3" */
export function formatOutputLocation(location: OutputLocation): string {
  return listOutputLocationPieces(location).join(" · ");
}
