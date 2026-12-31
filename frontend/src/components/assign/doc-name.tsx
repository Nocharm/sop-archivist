// 문서 이름 한 줄(번호 · 제목) - 보낸 곳 카드 · 추천 머리 · 비교가 함께 쓴다. 번호가 없는 문서는 제목이 번호 자리에 오므로(place-label.ts docNo) 그 자리도 줄어야 한다:
// 전에는 번호 자리가 줄지 않아, 번호 없는 문서의 긴 제목이 카드 밖으로 나가고 뒤의 바뀜 칩까지 밀어냈다. 제목이 따로 있으면 번호를 지키고 제목부터 줄인다.
interface DocNameProps {
  /** 번호, 없으면 제목 */
  docNo: string;
  /** 번호가 따로 있을 때의 제목 - 없으면 빈 글 */
  title: string;
}

export function DocName({ docNo, title }: DocNameProps) {
  return (
    <span className="asg-doc-n">
      <b data-tip={docNo} data-tip-clip="">
        {docNo}
      </b>
      {title !== "" && (
        <span className="asg-ellipsis" data-tip={title} data-tip-clip="">
          {title}
        </span>
      )}
    </span>
  );
}
