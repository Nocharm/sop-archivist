// New 문장 자리 미리보기 - 용지 조각처럼 그 문장을 앞뒤 줄 사이에, 표 칸이면 머리 행 아래 제 행으로 그린다(재료는 lib/place-preview-model).
// 같은 글 판의 줄(F6)과 고른 추천 카드 아래(F5 표 칸 후보, D8)가 함께 쓴다. 글은 문서의 글 그대로라 화면 언어와 상관없다.
import type { PlacePreview as Preview } from "@/lib/place-preview-model";

interface PlacePreviewProps {
  preview: Preview;
  /** 자리 이름("WI-04 · Table 2") - 줄이 이미 적었으면 비운다 */
  label?: string;
  testId: string;
}

export function PlacePreview({ preview, label, testId }: PlacePreviewProps) {
  return (
    <span className="place-pv" data-kind={preview.kind} data-testid={testId}>
      {label && <span className="place-pv-label">{label}</span>}
      {preview.kind === "lines" ? (
        <>
          {preview.before !== null && <span className="place-pv-far">{preview.before}</span>}
          <span className="place-pv-hit">{preview.text}</span>
          {preview.after !== null && <span className="place-pv-far">{preview.after}</span>}
        </>
      ) : (
        // 열 수는 표마다 달라 인라인으로 - 폭은 칸이 똑같이 나눠 갖는다(minmax(0, 1fr): 긴 글이 표를 밀지 않는다)
        <span className="place-pv-grid" data-clipped={preview.isClipped ? "" : undefined} style={{ gridTemplateColumns: `repeat(${preview.row.length}, minmax(0, 1fr))` }}>
          {preview.head?.map((text, col) => (
            <span key={`h${col}`} className="place-pv-th">{text}</span>
          ))}
          {preview.row.map((text, col) => (
            <span key={col} data-hit={col === preview.hit ? "" : undefined}>{text}</span>
          ))}
        </span>
      )}
    </span>
  );
}
