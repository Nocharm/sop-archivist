// 줄 글 속 아이콘 칩(N6-R7) - 아이콘 자리(at)에 16px 그림과 이름, 이름이 없으면 점선 테두리와 "?". 이름은 서버가 보낸 값(묶음 > 사전 이름)이다.
// 그림은 그 줄의 문서에서 읽는다(GET /documents/{id}/images/{md5}, EMF · WMF는 PNG로 다시 그린다 - lib/use-icon-image).
"use client";

import { getDocumentImagePath, type IconToken } from "@/lib/api-icons";
import { splitIconText } from "@/lib/icon-model";
import { useIconImage } from "@/lib/use-icon-image";

/** imagePath는 그림 주소(`/api` 뒤) - 줄 칩은 그 줄의 문서 그림, 관리 화면은 사전 그림 */
export function IconChip({ token, imagePath }: { token: IconToken; imagePath: string }) {
  const name = token.name ?? null;
  return (
    <span className="icon-chip" data-unnamed={name === null ? "" : undefined} data-testid={`icon-chip-${token.md5}`} data-name={name ?? ""}>
      <IconPicture imagePath={imagePath} className="icon-chip-img" />
      <span className="icon-chip-name">{name ?? "?"}</span>
    </span>
  );
}

/** 아이콘 그림 하나 - 받는 동안 · 못 그린 그림은 그리지 않는다(칩은 이름만, 판의 칸은 빈 테두리) */
export function IconPicture({ imagePath, className }: { imagePath: string; className?: string }) {
  const src = useIconImage(imagePath);
  if (src === null) return null;
  // eslint-disable-next-line @next/next/no-img-element -- 인증 헤더로 받은 그림의 object URL · data 주소라 next/image가 다루지 못한다
  return <img src={src} alt="" className={className} />;
}

/** 줄 글 - 아이콘 자리마다 칩을 끼운다(토큰이 없으면 글 그대로) */
export function IconText({ text, tokens, documentId }: { text: string; tokens: readonly IconToken[]; documentId: number }) {
  if (tokens.length === 0) return <>{text}</>;
  return (
    <>
      {splitIconText(text, tokens).map((part, index) =>
        part.kind === "text" ? <span key={index}>{part.text}</span> : <IconChip key={index} token={part.token} imagePath={getDocumentImagePath(documentId, part.token.md5)} />,
      )}
    </>
  );
}
