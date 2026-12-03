// 업로드의 순수 흐름(착수 결정 K3) - 고르기 → 모두 읽기 → 차례로 보내기 → 줄마다 상태.
// 사내 PC의 DRM 프로그램은 파일을 고른 직후 잠깐만 복호화해 준다 - 여러 파일을 하나씩 읽으며 보내면 뒤 파일이 거절됐다.
// 그래서 고르거나 놓은 그 이벤트 처리 안에서 모든 File을 읽기 시작해 바이트를 메모리에 두고, 서버에는 그 바이트를 하나씩 차례로 보낸다
// (서버는 동시에 둘까지 파싱한다 - N2-R1). 읽기가 실패한 파일은 그 줄에 까닭을 보이고 나머지는 보낸다.
import type { DocSide } from "./api-documents";

export type ReadOutcome = { ok: true; bytes: ArrayBuffer } | { ok: false; error: unknown };

/** 고른 파일 하나 - 바이트는 고르는 순간 읽기 시작한 약속이다(File을 다시 읽지 않는다) */
export interface PickedFile {
  id: string;
  side: DocSide;
  name: string;
  size: number;
  bytes: Promise<ReadOutcome>;
}

/** reading → (waiting → sending → done | sendError) | readError */
export type UploadState = "reading" | "waiting" | "sending" | "done" | "readError" | "sendError";

/** 화면의 처리 중 줄 하나 */
export interface UploadItem {
  id: string;
  side: DocSide;
  name: string;
  size: number;
  state: UploadState;
  error: unknown;
}

export interface UploadPatch<T> {
  state: UploadState;
  error?: unknown;
  /** done일 때 보내기의 응답 */
  result?: T;
}

function readFile(file: File): Promise<ArrayBuffer> {
  return file.arrayBuffer();
}

/** 고른 파일들의 읽기를 지금 모두 시작한다 - 고르기 · 놓기 이벤트 처리 안에서 부른다(await 없이). 읽기 실패는 던지지 않고 결과에 담는다 */
export function pickFiles(files: readonly File[], side: DocSide, makeId: () => string, read: (file: File) => Promise<ArrayBuffer> = readFile): PickedFile[] {
  return files.map((file) => {
    let started: Promise<ArrayBuffer>;
    try {
      started = read(file);
    } catch (error) {
      started = Promise.reject(error);
    }
    const bytes = started.then(
      (buffer): ReadOutcome => ({ ok: true, bytes: buffer }),
      (error: unknown): ReadOutcome => ({ ok: false, error }),
    );
    return { id: makeId(), side, name: file.name, size: file.size, bytes };
  });
}

export function buildUploadItems(picked: readonly PickedFile[]): UploadItem[] {
  return picked.map(({ id, side, name, size }) => ({ id, side, name, size, state: "reading", error: null }));
}

/**
 * 모든 읽기가 끝나기를 기다린 뒤, 읽힌 파일을 고른 차례로 하나씩 보낸다 - 보내기 하나가 끝나야 다음을 보낸다.
 * 읽기 실패(readError)와 보내기 거절(sendError)은 그 줄만 표시하고 다음 파일로 간다.
 */
export async function sendInOrder<T>(
  picked: readonly PickedFile[],
  send: (file: { bytes: ArrayBuffer; name: string; side: DocSide }) => Promise<T>,
  onUpdate: (id: string, patch: UploadPatch<T>) => void,
): Promise<void> {
  const outcomes = await Promise.all(picked.map((item) => item.bytes));
  picked.forEach((item, index) => {
    const outcome = outcomes[index];
    onUpdate(item.id, outcome.ok ? { state: "waiting" } : { state: "readError", error: outcome.error });
  });
  for (const [index, item] of picked.entries()) {
    const outcome = outcomes[index];
    if (!outcome.ok) continue;
    onUpdate(item.id, { state: "sending" });
    try {
      const result = await send({ bytes: outcome.bytes, name: item.name, side: item.side });
      onUpdate(item.id, { state: "done", result });
    } catch (error) {
      onUpdate(item.id, { state: "sendError", error });
    }
  }
}

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/** 파일 크기 - 1 MB 미만은 KB(반올림, 최소 1), 그 이상은 MB 소수 한 자리 */
export function formatFileSize(bytes: number): string {
  if (bytes < BYTES_PER_MB) return `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}
