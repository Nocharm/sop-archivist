// 업로드의 탭 메모리 - 처리 중 줄 · 보내기의 줄 · 같은 번호 물음 · 옛 꼴 물음을 묶음마다 여기에 둔다. Documents를 떠나도 보내기가 이어지고 물을 파일이 사라지지 않는다.
// 차례: ① 고른 묶음(batch)은 한 줄로 서서 하나씩 보낸다 ② 같은 번호 파일은 줄을 막지 않고 옆에 세워 두고 나머지를 먼저 보낸다 ③ 읽거나 보내는 것이 없을 때만 묻는다
// (업로드마다 revision이 올라 그 사이 바꾸면 409다) ④ 묻는 동안 · 바꾸는 동안은 보내기를 붙든다. 줄이 다 비었는데 Documents가 닫혀 있고 올리지 않은 파일이 남으면 한 번 알린다.
// 화면은 lib/use-uploads.ts로 읽는다. 바이트는 답할 때까지 들고 있고(K3 - File을 다시 읽지 않는다) 새로고침하면 사라진다.
import { findSameNumbers, uploadDocument, type DocumentWrite, type SopDocument } from "./api-documents";
import { loadBundle, readBundleRevision, setBundleRevision } from "./bundle-store";
import { EMPTY_SIDE_QUESTIONS, enqueueSideQuestion, finishSideQuestion, isUploading, type SideQuestionState } from "./side-question-model";
import { buildUploadItems, decideUploadRevision, sendInOrder, type PickedFile, type UploadItem, type UploadPatch } from "./upload-model";

/** 같은 쪽에 번호가 같은 문서가 있어 바꿀지 새로 올릴지 기다리는 파일 */
export interface WaitingFile {
  file: PickedFile;
  bytes: ArrayBuffer;
  documentId: number;
}

export interface UploadView {
  items: readonly UploadItem[];
  sideQuestions: SideQuestionState;
  /** 지금 물을 파일 - 읽거나 보내는 중이거나 이미 묻는 중이면 null */
  question: WaitingFile | null;
}

/** 열린 Documents 화면 - isStale은 그 사이 다른 사람이 써서 목록을 다시 읽어야 한다는 뜻 */
export interface UploadPage {
  onUploaded: (document: SopDocument, isStale: boolean) => void;
}

/** new = 새 문서로 올린다, closed = 올리지 않는다 */
export type ReplaceAnswer = "new" | "closed";

interface Batch {
  files: PickedFile[];
  /** 같은 번호가 있는지 먼저 본다 - "새 문서로 올리기"로 답한 파일은 보지 않는다 */
  checksNumbers: boolean;
}

interface Entry {
  bundleId: number;
  view: UploadView;
  batches: Batch[];
  waiting: WaitingFile[];
  isRunning: boolean;
  /** 창에 띄운 파일과 그 창을 띄운 화면 */
  asking: { fileId: string; page: UploadPage | undefined } | null;
  isReplacing: boolean;
  /** 로그아웃 · 사용자 전환 · 묶음 지우기로 버렸다 - 남은 파일을 보내지 않고 늦은 응답도 버린다 */
  isDropped: boolean;
}

export const EMPTY_UPLOADS: UploadView = { items: [], sideQuestions: EMPTY_SIDE_QUESTIONS, question: null };

const entries = new Map<number, Entry>();
const pages = new Map<number, UploadPage>();
const listeners = new Set<() => void>();
type LeftListener = (bundleId: number, count: number) => void;
const leftListeners = new Set<LeftListener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeUploads(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readUploads(bundleId: number): UploadView {
  return entries.get(bundleId)?.view ?? EMPTY_UPLOADS;
}

/** 어느 묶음이든 아직 올리는 중이거나 답을 기다리는 파일이 있다 - 탭을 닫으면 사라진다 */
export function hasPendingUploads(): boolean {
  return [...entries.values()].some((entry) => isUploading(entry.view.items));
}

/** Documents가 닫힌 채 줄이 비었는데 올리지 않은 파일이 남았을 때 */
export function onUploadsLeft(listener: LeftListener): () => void {
  leftListeners.add(listener);
  return () => leftListeners.delete(listener);
}

function openEntry(bundleId: number): Entry {
  const existing = entries.get(bundleId);
  if (existing !== undefined) return existing;
  const entry: Entry = { bundleId, view: EMPTY_UPLOADS, batches: [], waiting: [], isRunning: false, asking: null, isReplacing: false, isDropped: false };
  entries.set(bundleId, entry);
  return entry;
}

function publish(entry: Entry, change: Partial<Pick<UploadView, "items" | "sideQuestions">> = {}): void {
  entry.view = { ...entry.view, ...change, question: entry.isRunning || entry.asking !== null ? null : (entry.waiting[0] ?? null) };
  emit();
}

function noticeLeft(entry: Entry): void {
  const count = entry.view.items.length;
  if (entry.isDropped || entry.isRunning || pages.has(entry.bundleId) || count === 0) return;
  for (const listener of leftListeners) listener(entry.bundleId, count);
}

function handleUpdate(entry: Entry, id: string, patch: UploadPatch<DocumentWrite>): void {
  if (entry.isDropped) return;
  const { bundleId, view } = entry;
  if (patch.state !== "done" || patch.result === undefined) {
    publish(entry, { items: view.items.map((item) => (item.id === id ? { ...item, state: patch.state, error: patch.error ?? null } : item)) });
    return;
  }
  const { document, bundle_revision: revision } = patch.result;
  const isStale = decideUploadRevision(readBundleRevision(bundleId), revision) === "reload";
  // 그 사이에 다른 사람이 썼으면 묶음을 다시 읽는다 - 그 쓰기를 건너뛴 revision으로 고치면 409 없이 덮어쓰게 된다
  if (isStale) void loadBundle(bundleId);
  else setBundleRevision(bundleId, revision);
  pages.get(bundleId)?.onUploaded(document, isStale);
  publish(entry, { items: view.items.filter((item) => item.id !== id), sideQuestions: enqueueSideQuestion(view.sideQuestions, document) });
}

/** 같은 쪽에 번호가 같은 문서가 이미 있는 파일 → 그 문서 id. 묻지 못하면(서버 오류) 없는 것으로 보고 새로 올린다 */
async function findExisting(bundleId: number, files: readonly PickedFile[]): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  const items = files.filter((file) => file.bytes !== null);
  if (items.length === 0) return found;
  try {
    const answers = await findSameNumbers(bundleId, { side: items[0].side, file_names: items.map((item) => item.name) });
    items.forEach((item, index) => {
      const documentId = answers[index]?.document_id ?? null;
      if (documentId !== null) found.set(item.id, documentId);
    });
  } catch (error) {
    console.warn("same-number check failed", error);
  }
  return found;
}

async function sendBatch(entry: Entry, { files, checksNumbers }: Batch): Promise<void> {
  const { bundleId } = entry;
  const existing = checksNumbers ? await findExisting(bundleId, files) : new Map<string, number>();
  await sendInOrder(
    files.filter((file) => !existing.has(file.id)),
    ({ bytes, name, side }) => {
      // 사용자가 바뀐 뒤에 남은 파일을 보내면 다음 사용자의 이름으로 올라간다
      if (entry.isDropped) throw new Error("uploads were dropped");
      return uploadDocument(bundleId, { bytes, fileName: name, side });
    },
    (id, patch) => handleUpdate(entry, id, patch),
  );
  for (const file of files) {
    const documentId = existing.get(file.id);
    if (documentId === undefined) continue;
    const outcome = await file.bytes;
    if (outcome === null || !outcome.ok) {
      handleUpdate(entry, file.id, { state: "readError", error: outcome?.error });
      continue;
    }
    entry.waiting.push({ file, bytes: outcome.bytes, documentId });
    handleUpdate(entry, file.id, { state: "waiting" });
  }
}

/** 줄 선 것을 차례로 보낸다 - 이미 보내는 중이거나 묻는 중이면 그 일이 끝날 때 이어진다 */
async function sendQueued(entry: Entry): Promise<void> {
  if (entry.isRunning || entry.asking !== null || entry.batches.length === 0) return;
  entry.isRunning = true;
  publish(entry);
  for (let batch = entry.batches.shift(); batch !== undefined; batch = entry.batches.shift()) await sendBatch(entry, batch);
  entry.isRunning = false;
  publish(entry);
  noticeLeft(entry);
}

/** 한 칸에서 고른 파일들을 줄 끝에 세운다 - 읽기는 고른 그 자리에서 이미 시작했다(pickFiles) */
export function addUploads(bundleId: number, files: PickedFile[]): void {
  const entry = openEntry(bundleId);
  entry.batches.push({ files, checksNumbers: true });
  publish(entry, { items: [...entry.view.items, ...buildUploadItems(files)] });
  void sendQueued(entry);
}

/** 거절된 줄을 닫는다 */
export function dismissUpload(bundleId: number, id: string): void {
  const entry = entries.get(bundleId);
  if (entry !== undefined) publish(entry, { items: entry.view.items.filter((item) => item.id !== id) });
}

/** 옛 꼴 물음에 답했다 */
export function finishUploadSideQuestion(bundleId: number, documentId: number): void {
  const entry = entries.get(bundleId);
  if (entry !== undefined) publish(entry, { sideQuestions: finishSideQuestion(entry.view.sideQuestions, documentId) });
}

/** 물음을 연다 - 지금 물을 차례의 파일일 때만 true. 답하거나 화면을 떠날 때까지 보내기를 붙든다 */
export function openQuestion(bundleId: number, fileId: string): boolean {
  const entry = entries.get(bundleId);
  if (entry === undefined || entry.view.question?.file.id !== fileId) return false;
  entry.asking = { fileId, page: pages.get(bundleId) };
  publish(entry);
  return true;
}

function releaseQuestion(entry: Entry): void {
  entry.asking = null;
  publish(entry);
  void sendQueued(entry);
}

/** 답을 듣지 못한 채 다른 창이 자리를 가져갔다 - 그 파일은 기다리다가 창이 닫히면 다시 묻는다 */
export function parkQuestion(bundleId: number): void {
  const entry = entries.get(bundleId);
  if (entry !== undefined && entry.asking !== null && !entry.isReplacing) releaseQuestion(entry);
}

function closeQuestion(entry: Entry, answer: ReplaceAnswer): void {
  const fileId = entry.asking?.fileId;
  const answered = entry.waiting.find((item) => item.file.id === fileId);
  entry.waiting = entry.waiting.filter((item) => item !== answered);
  if (answered !== undefined && answer === "new") {
    // 뒤에 고른 것보다 먼저 - 답한 파일부터 간다
    entry.batches.unshift({ files: [answered.file], checksNumbers: false });
  } else {
    entry.view = { ...entry.view, items: entry.view.items.filter((item) => item.id !== fileId) };
  }
  releaseQuestion(entry);
}

/** 창에서 답했다 - 지금 묻는 파일이 아니면(화면을 떠난 뒤의 늦은 답) 버린다 */
export function answerQuestion(bundleId: number, fileId: string, answer: ReplaceAnswer): void {
  const entry = entries.get(bundleId);
  if (entry?.asking?.fileId === fileId) closeQuestion(entry, answer);
}

/** 묻던 파일로 바꾸기 시작했다 - 화면을 떠나도 끝날 때까지 다시 묻지 않고 보내기도 붙든다 */
export function beginReplace(bundleId: number): void {
  const entry = entries.get(bundleId);
  if (entry !== undefined) entry.isReplacing = true;
}

/** 바꾸기가 끝났다 - document는 바뀐 문서, 실패했으면 null(파일은 그대로 기다린다) */
export function finishReplace(bundleId: number, document: SopDocument | null): void {
  const entry = entries.get(bundleId);
  if (entry === undefined || entry.asking === null) return;
  entry.isReplacing = false;
  const page = pages.get(bundleId);
  const isSamePage = page !== undefined && page === entry.asking.page;
  if (document !== null) {
    // 떠났다 돌아온 화면은 바꾸기 앞의 목록일 수 있다
    if (!isSamePage) page?.onUploaded(document, true);
    closeQuestion(entry, "closed");
  } else if (!isSamePage) {
    // 창이 이미 없다 - 다음에 다시 묻는다
    releaseQuestion(entry);
    noticeLeft(entry);
  }
}

/** Documents가 열렸다 - 돌려준 함수로 닫힘을 알린다. 답하지 않고 떠난 파일은 그대로 기다린다 */
export function registerUploadPage(bundleId: number, page: UploadPage): () => void {
  pages.set(bundleId, page);
  return () => {
    if (pages.get(bundleId) !== page) return;
    pages.delete(bundleId);
    parkQuestion(bundleId);
  };
}

/** 묶음이 지워졌거나 더는 열 수 없다 - 기다리던 파일을 버린다 */
export function dropUploads(bundleId: number): void {
  const entry = entries.get(bundleId);
  if (entry === undefined) return;
  entry.isDropped = true;
  entry.batches = [];
  entry.waiting = [];
  entries.delete(bundleId);
  emit();
}

/** 로그아웃 · 사용자 전환 때 - 앞 사용자의 파일이 다음 사용자에게 보이거나 그 이름으로 올라가지 않게 */
export function clearUploads(): void {
  for (const bundleId of [...entries.keys()]) dropUploads(bundleId);
}
