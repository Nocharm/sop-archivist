// 업로드의 순수 흐름(착수 결정 K3) - 고르기 → 모두 읽기 → 차례로 보내기 → 줄마다 상태.
// 사내 PC의 DRM 프로그램은 파일을 고른 직후 잠깐만 복호화해 준다 - 여러 파일을 하나씩 읽으며 보내면 뒤 파일이 거절됐다.
// 그래서 고르거나 놓은 그 이벤트 처리 안에서 모든 File을 읽기 시작해 바이트를 메모리에 두고, 서버에는 그 바이트를 하나씩 차례로 보낸다
// (서버는 동시에 둘까지 파싱한다 - N2-R1). 읽기가 실패한 파일은 그 줄에 까닭을 보이고 나머지는 보낸다.
// 서버 상한(max_file_bytes)을 넘는 파일은 읽지도 보내지도 않고 그 줄에서 거절한다. 보낸 파일의 바이트는 바로 놓는다(묶음 전체를 메모리에 쥐지 않게).
import type { DocSide } from "./api-documents";

export type ReadOutcome = { ok: true; bytes: ArrayBuffer } | { ok: false; error: unknown };

/** 고른 파일 하나 - 바이트는 고르는 순간 읽기 시작한 약속이다(File을 다시 읽지 않는다).
 *  null = 읽지 않음(상한을 넘음) 또는 보낸 뒤 놓음 */
export interface PickedFile {
  id: string;
  side: DocSide;
  name: string;
  size: number;
  bytes: Promise<ReadOutcome> | null;
  /** 읽지 않고 거절한 까닭 - 상한을 넘으면 "too_large" */
  refusal: "too_large" | null;
}

/** reading → (waiting → sending → done | sendError) | readError, 상한을 넘으면 처음부터 tooLarge */
export type UploadState = "reading" | "waiting" | "sending" | "done" | "readError" | "sendError" | "tooLarge";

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

export interface PickOptions {
  /** 서버 업로드 상한(바이트) - 넘는 파일은 읽지 않는다. null이면 모른다(모두 읽는다, 서버가 거절한다) */
  maxBytes: number | null;
  read?: (file: File) => Promise<ArrayBuffer>;
}

/** 고른 파일들의 읽기를 지금 모두 시작한다 - 고르기 · 놓기 이벤트 처리 안에서 부른다(await 없이). 읽기 실패는 던지지 않고 결과에 담는다 */
export function pickFiles(files: readonly File[], side: DocSide, makeId: () => string, { maxBytes, read = readFile }: PickOptions): PickedFile[] {
  return files.map((file) => {
    if (maxBytes !== null && file.size > maxBytes) {
      return { id: makeId(), side, name: file.name, size: file.size, bytes: null, refusal: "too_large" };
    }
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
    return { id: makeId(), side, name: file.name, size: file.size, bytes, refusal: null };
  });
}

export function buildUploadItems(picked: readonly PickedFile[]): UploadItem[] {
  return picked.map(({ id, side, name, size, refusal }) => ({ id, side, name, size, state: refusal ? "tooLarge" : "reading", error: null }));
}

/**
 * 모든 읽기가 끝나기를 기다린 뒤, 읽힌 파일을 고른 차례로 하나씩 보낸다 - 보내기 하나가 끝나야 다음을 보낸다.
 * 읽기 실패(readError)와 보내기 거절(sendError)은 그 줄만 표시하고 다음 파일로 간다. 읽지 않은 파일(상한 넘음)은 건너뛴다.
 * 보내기가 끝난 파일(그리고 읽기가 실패한 파일)의 바이트는 그 자리에서 놓는다(item.bytes = null).
 */
export async function sendInOrder<T>(
  picked: PickedFile[],
  send: (file: { bytes: ArrayBuffer; name: string; side: DocSide }) => Promise<T>,
  onUpdate: (id: string, patch: UploadPatch<T>) => void,
): Promise<void> {
  const reading = picked.filter((item) => item.bytes !== null);
  const outcomes: (ReadOutcome | null)[] = await Promise.all(reading.map((item) => item.bytes));
  reading.forEach((item, index) => {
    const outcome = outcomes[index];
    if (outcome?.ok) {
      onUpdate(item.id, { state: "waiting" });
      return;
    }
    item.bytes = null;
    outcomes[index] = null;
    onUpdate(item.id, { state: "readError", error: outcome?.error });
  });
  for (const [index, item] of reading.entries()) {
    const outcome = outcomes[index];
    if (!outcome?.ok) continue;
    onUpdate(item.id, { state: "sending" });
    try {
      const result = await send({ bytes: outcome.bytes, name: item.name, side: item.side });
      onUpdate(item.id, { state: "done", result });
    } catch (error) {
      onUpdate(item.id, { state: "sendError", error });
    } finally {
      // 이 파일의 바이트를 쥐는 곳 둘(약속 · 결과 목록)을 놓는다 - 다음 파일을 보내는 동안 앞 파일이 메모리에 남지 않게
      item.bytes = null;
      outcomes[index] = null;
    }
  }
}

/**
 * 업로드 응답의 묶음 revision을 받아들일지 - 업로드는 revision을 검사하지 않으므로(K1), 응답 값이 지금+1이 아니면 그 사이에 다른 사람이
 * 쓴 것이다. 그 값을 그대로 받으면 남의 쓰기를 건너뛴 화면이 다음 고치기에서 409 없이 덮어쓴다 - 그때는 묶음과 목록을 다시 읽는다.
 */
export function decideUploadRevision(current: number | null, next: number): "take" | "reload" {
  return current !== null && next === current + 1 ? "take" : "reload";
}

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/** 파일 크기 - 1 MB 미만은 KB(반올림, 최소 1), 그 이상은 MB 소수 한 자리 */
export function formatFileSize(bytes: number): string {
  if (bytes < BYTES_PER_MB) return `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}
