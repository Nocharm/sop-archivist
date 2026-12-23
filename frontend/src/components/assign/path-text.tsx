// 경로 한 줄(문서 › 장 › 절 › 문단) - 좁으면 가운데를 줄인다. 같은 문서의 후보는 끝(1.2.1 › A)만 다르니 끝은 끝까지 남긴다.
const SEPARATOR = " › ";

export function PathText({ path }: { path: string }) {
  const parts = path.split(SEPARATOR);
  const nTail = parts.length > 3 ? 2 : 1;
  if (parts.length <= nTail) return path;
  return (
    <span className="asg-path">
      <span className="asg-path-head">{parts.slice(0, -nTail).join(SEPARATOR)}</span>
      <span className="asg-path-tail">{SEPARATOR + parts.slice(-nTail).join(SEPARATOR)}</span>
    </span>
  );
}
