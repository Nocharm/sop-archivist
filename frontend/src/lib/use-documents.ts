// 묶음의 문서 목록을 읽어 두는 훅 - 화면에 들어올 때 읽고(useLoaded), 쓰기 응답(올린 문서 · 고친 문서)은 다시 읽지 않고 바로 넣는다.
// 읽은 목록의 bundle_revision은 묶음 캐시에 넣는다 - 다음 쓰기가 그 값을 싣는다.
"use client";

import { useState } from "react";

import { listDocuments, type DocumentList, type SopDocument } from "./api-documents";
import { setBundleRevision } from "./bundle-store";
import { useLoaded } from "./use-loaded";

interface LocalDocuments {
  /** 이 목록을 시작한 읽기 결과 - 다시 읽으면 바뀌어 손으로 넣은 것을 버리고 서버 것으로 돌아간다 */
  from: DocumentList | null;
  documents: SopDocument[];
}

export interface DocumentsState {
  /** 아직 읽지 못했으면 null */
  documents: SopDocument[] | null;
  /** 업로드 상한(바이트) - 아직 읽지 못했으면 null */
  maxFileBytes: number | null;
  error: unknown;
  isLoading: boolean;
  reload: () => void;
  /** 쓰기 응답의 문서를 넣는다 - 있으면 바꾸고 없으면 끝에 더한다 */
  putDocument: (document: SopDocument) => void;
  removeDocument: (documentId: number) => void;
}

export function useDocuments(bundleId: number): DocumentsState {
  const loaded = useLoaded(
    (signal) =>
      listDocuments(bundleId, signal).then((list) => {
        setBundleRevision(bundleId, list.bundle_revision);
        return list;
      }),
    String(bundleId),
  );
  const [local, setLocal] = useState<LocalDocuments>({ from: null, documents: [] });
  // 새로 읽은 목록이 오면 그것으로 - 렌더 중 상태 맞추기(이펙트 없이)
  if (loaded.data !== null && local.from !== loaded.data) setLocal({ from: loaded.data, documents: loaded.data.documents });

  return {
    documents: loaded.data === null ? null : local.from === loaded.data ? local.documents : loaded.data.documents,
    maxFileBytes: loaded.data?.max_file_bytes ?? null,
    error: loaded.error,
    isLoading: loaded.isLoading,
    reload: loaded.reload,
    putDocument: (document) =>
      setLocal((prev) => {
        const exists = prev.documents.some((item) => item.id === document.id);
        return { ...prev, documents: exists ? prev.documents.map((item) => (item.id === document.id ? document : item)) : [...prev.documents, document] };
      }),
    removeDocument: (documentId) => setLocal((prev) => ({ ...prev, documents: prev.documents.filter((item) => item.id !== documentId) })),
  };
}
