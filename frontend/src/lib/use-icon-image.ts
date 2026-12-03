// 아이콘 그림 읽기(N06) - 인증 헤더가 필요한 그림 주소를 한 번 받아 화면에 쓸 주소로 바꿔 둔다(같은 주소는 모든 칩이 함께 쓴다).
// 보통 그림은 object URL, EMF · WMF는 emf-converter(lite)가 PNG로 다시 그린 data 주소. 못 그리면 null(칩은 그림 없이 이름만).
// object URL은 풀지 않는다 - 아이콘 종류는 묶음마다 수십 개이고 작아서, 화면을 오가며 다시 받는 것보다 남겨 두는 편이 싸다.
"use client";

import { useEffect, useState } from "react";

import { apiFetchBlob } from "./api";
import { isMetafile } from "./icon-model";

const METAFILE_DPI_SCALE = 2; // 16 · 32px 칩에 또렷하게 - 크게 그려 줄인다
const METAFILE_TIMEOUT_MS = 3000; // 깨진 메타파일이 화면을 붙잡지 않게
const cache = new Map<string, Promise<string | null>>();

async function toDisplayUrl(blob: Blob): Promise<string | null> {
  const buffer = await blob.arrayBuffer();
  if (isMetafile(new DataView(buffer))) {
    const { convertMetafileToDataUrl } = await import("emf-converter/lite");
    const png = await convertMetafileToDataUrl(buffer, { dpiScale: METAFILE_DPI_SCALE, timeoutMs: METAFILE_TIMEOUT_MS });
    return png !== null && png.startsWith("data:image/png") ? png : null;
  }
  if (!blob.type.startsWith("image/")) return null; // 그리지 못하는 형식(서버가 octet-stream으로 준 것)
  return URL.createObjectURL(blob);
}

/** 그림 주소(`/api` 뒤) → 화면 주소 약속. 같은 주소는 한 번만 받는다. 받기 · 그리기가 실패하면 null이고 남기지 않는다(다음에 다시 받는다) */
export function loadIconImage(path: string): Promise<string | null> {
  let found = cache.get(path);
  if (found === undefined) {
    found = apiFetchBlob(path)
      .then(toDisplayUrl)
      .catch(() => {
        cache.delete(path); // 끊김 · 깨진 그림 - 칩은 그림 없이 이름만 보인다
        return null;
      });
    cache.set(path, found);
  }
  return found;
}

/** 그림 주소의 화면 주소 - 받는 동안과 못 받았으면 null */
export function useIconImage(path: string | null): string | null {
  const [state, setState] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (path === null) return;
    let isAlive = true;
    void loadIconImage(path).then((url) => {
      if (isAlive) setState({ path, url });
    });
    return () => {
      isAlive = false;
    };
  }, [path]);
  return state !== null && state.path === path ? state.url : null;
}
