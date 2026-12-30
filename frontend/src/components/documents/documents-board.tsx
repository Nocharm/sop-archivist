// Documents 단계의 본문 - As-is · To-be 두 칸. 칸마다 끌어 놓기 업로드 상자, 처리 중 줄, 문서 줄.
// 업로드: 고르거나 놓는 순간 모든 파일을 읽기 시작하고(K3) 읽기가 끝나면 하나씩 차례로 보낸다(lib/upload-model.ts). 여러 번 골라도
// 보내기는 한 줄로 선다(앞에 고른 것이 다 간 뒤). 상한을 넘는 파일은 읽지도 보내지도 않는다. 쓰기는 묶음의 revision을 싣고, 다른 사람이
// 먼저 고쳤으면(409) 다시 읽는다. 업로드는 revision을 검사하지 않으므로 응답 revision이 지금+1이 아니면 받지 않고 다시 읽는다.
// 올린 To-be가 옛 꼴 점수면(서버의 ask_side) 그 문서에 한 번 "To-be가 맞나요?"를 묻는다(N5-R6, lib/side-question-model.ts).
// 같은 쪽에 번호가 같은 문서가 이미 있는 파일은 보내기 전에 바꿀지 새로 올릴지 묻는다(사용자 결정 2026-12-29 - 줄의 "고친 파일로 바꾸기"와 같은 창 replace-modal.tsx).
// 줄 끝 단추는 두 쪽 같다(lib/document-model.listRowActions). Re-read는 지워질 매핑 · 문단 조작 수(impact)를 먼저 보이고, 쓰면 그 줄과 revision만 넣는다.
"use client";

import { Files, History, RotateCw, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent, type CSSProperties } from "react";

import { DocumentRow } from "@/components/documents/document-row";
import { OriginalModal } from "@/components/documents/original-modal";
import { ReplaceModal } from "@/components/documents/replace-modal";
import { SideQuestionModal } from "@/components/documents/side-question-modal";
import { DOCX_ACCEPT, UploadDropBox } from "@/components/documents/upload-drop-box";
import { UploadRow } from "@/components/documents/upload-row";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import {
  answerSideQuestion,
  deleteDocument,
  DOC_SIDES,
  findSameNumbers,
  getDocumentImpact,
  getRereadImpact,
  getRevertImpact,
  previewReplace,
  replaceDocument,
  rereadDocument,
  revertDocument,
  updateDocument,
  uploadDocument,
  type DocSide,
  type SideAnswer,
  type DocumentUpdateInput,
  type DocumentWrite,
  type ReplacePreview,
  type RereadImpact,
  type RevertImpact,
  type SopDocument,
} from "@/lib/api-documents";
import { listAxisValues } from "@/lib/api-axis";
import { hasPermission } from "@/lib/access";
import { humanizeApiError } from "@/lib/api-errors";
import { downloadParagraphExcel } from "@/lib/api-paragraphs";
import { loadBundle, readBundleRevision, setBundleRevision, useBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { genId } from "@/lib/id";
import { formatKst } from "@/lib/datetime";
import { useLeaveGuard } from "@/lib/leave-guard";
import { saveBlob } from "@/lib/save-file";
import { EMPTY_SIDE_QUESTIONS, enqueueSideQuestion, finishSideQuestion, isUploading, pickSideQuestion, sendWithConflictRetry } from "@/lib/side-question-model";
import { getAssignDocHref } from "@/lib/stages";
import { buildUploadItems, decideUploadRevision, pickFiles, sendInOrder, type PickedFile, type UploadItem, type UploadPatch } from "@/lib/upload-model";
import { buildDocumentsSituation } from "@/lib/manual-situation";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useLoaded } from "@/lib/use-loaded";
import { forgetOriginal } from "@/lib/use-original-render";
import { usePutManualSituation } from "@/lib/use-manual-situation";
import { useDocuments } from "@/lib/use-documents";
import { useMe } from "@/lib/session";

interface PendingDelete {
  document: SopDocument;
  mappings: number;
}

/** 다시 읽기 확인 - 그 문서와 남고 지워질 수. 세는 중이면 null(서버가 한 번 파싱해 세어 긴 문서는 몇 초 걸린다) */
interface PendingReread {
  document: SopDocument;
  impact: RereadImpact | null;
}

const UPLOAD_REFUSALS: ReadonlySet<string> = new Set(["replace_same_file", "duplicate_document", "replace_unreadable"]);

/** 업로드 상자에서 온 바꾸기의 답 - new면 새 문서로 올린다 */
type ReplaceAnswer = "new" | "closed";

/** 고친 파일로 바꾸기 - 고른 파일과 서버가 센 것. preview · refusal이 둘 다 null이면 세는 중 */
interface PendingReplace {
  document: SopDocument;
  fileName: string;
  bytes: ArrayBuffer;
  preview: ReplacePreview | null;
  refusal: unknown;
  /** 업로드 상자에서 같은 번호로 왔을 때만 - 창이 닫히면 답을 알린다 */
  answer: ((answer: ReplaceAnswer) => void) | null;
}

interface PendingRevert {
  document: SopDocument;
  impact: RevertImpact | null;
}

export function DocumentsBoard({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  const { bundle } = useBundle(bundleId);
  const docs = useDocuments(bundleId);
  const me = useMe();
  // 공장 · 기기 고르는 목록 - 읽지 못해도 문서 줄은 그대로 돈다(고르기만 잠긴다)
  const axisValues = useLoaded((signal) => listAxisValues(signal)).data?.values ?? null;
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [sideQuestions, setSideQuestions] = useState(EMPTY_SIDE_QUESTIONS);
  const [isAnswering, setIsAnswering] = useState(false);
  // 원본 창을 연 문서의 id - 목록에서 사라지면(지움) 창도 닫힌다
  const [originalId, setOriginalId] = useState<number | null>(null);
  const [pendingReread, setPendingReread] = useState<PendingReread | null>(null);
  const [isRereading, setIsRereading] = useState(false);
  const [pendingReplace, setPendingReplace] = useState<PendingReplace | null>(null);
  const [isReplacing, setIsReplacing] = useState(false);
  const [pendingRevert, setPendingRevert] = useState<PendingRevert | null>(null);
  const [isReverting, setIsReverting] = useState(false);
  const replaceInput = useRef<HTMLInputElement>(null);
  // 파일 고르기 창을 연 줄의 문서
  const replaceFor = useRef<SopDocument | null>(null);
  // 보내기의 줄 - 새로 고른 파일은 앞의 보내기가 다 끝난 뒤에 간다(읽기는 고른 그 자리에서 이미 시작했다)
  const sendQueue = useRef<Promise<void>>(Promise.resolve());
  // 구성원이 아닌 채 보면(bundle.admin · bundle.view) 고치지 않는다. 원본 · 문단 Excel은 내용을 읽는 사람(구성원 · bundle.view - 서버의 can_read)에게
  const canWrite = bundle?.my_role != null;
  const canRead = bundle?.can_read ?? false;

  // 올리는 중에 탭을 닫거나 새로고침하면 아직 안 간 파일이 사라진다 - 브라우저가 한 번 묻는다. 앱 안에서 옮겨 가면 보내기가 이어지니 막지 않는다
  useLeaveGuard(isUploading(uploads), null);

  usePutManualSituation(() => (docs.documents === null || bundle === null ? null : buildDocumentsSituation(docs.documents, canWrite, t)));

  function handleUploadUpdate(id: string, patch: UploadPatch<DocumentWrite>) {
    if (patch.state === "done" && patch.result) {
      if (decideUploadRevision(readBundleRevision(bundleId), patch.result.bundle_revision) === "take") {
        setBundleRevision(bundleId, patch.result.bundle_revision);
      } else {
        // 그 사이에 다른 사람이 썼다 - 그 쓰기를 건너뛴 revision으로 고치면 409 없이 덮어쓰게 된다
        void loadBundle(bundleId);
        docs.reload();
      }
      docs.putDocument(patch.result.document);
      const uploaded = patch.result.document;
      setSideQuestions((prev) => enqueueSideQuestion(prev, uploaded));
      setUploads((prev) => prev.filter((item) => item.id !== id));
      return;
    }
    setUploads((prev) => prev.map((item) => (item.id === id ? { ...item, state: patch.state, error: patch.error ?? null } : item)));
  }

  /** 고르기 · 놓기 이벤트 처리 안에서 부른다 - 읽기를 지금 시작해야 한다(K3) */
  function handlePick(side: DocSide, files: File[]) {
    const picked = pickFiles(files, side, genId, { maxBytes: docs.maxFileBytes });
    setUploads((prev) => [...prev, ...buildUploadItems(picked)]);
    sendQueue.current = sendQueue.current.then(async () => {
      const existing = await findExisting(side, picked);
      await sendNew(picked.filter((item) => !existing.has(item.id)));
      for (const item of picked) {
        const document = existing.get(item.id);
        if (document !== undefined) await askReplace(item, document);
      }
    });
  }

  // 앞의 보내기가 끝난 뒤에 불린다 - 그때의 목록에서 찾는다
  const findDocument = useLatestCallback((documentId: number | null) => docs.documents?.find((document) => document.id === documentId));

  function sendNew(items: PickedFile[]): Promise<void> {
    return sendInOrder(items, ({ bytes, name, side }) => uploadDocument(bundleId, { bytes, fileName: name, side }), handleUploadUpdate);
  }

  /** 고른 파일 가운데 같은 쪽에 번호가 같은 문서가 이미 있는 것 - 묻지 못하면(서버 오류) 없는 것으로 보고 전처럼 새로 올린다 */
  async function findExisting(side: DocSide, picked: readonly PickedFile[]): Promise<Map<string, SopDocument>> {
    const found = new Map<string, SopDocument>();
    const items = picked.filter((item) => item.bytes !== null);
    if (items.length === 0) return found;
    try {
      const answers = await findSameNumbers(bundleId, { side, file_names: items.map((item) => item.name) });
      items.forEach((item, index) => {
        const document = findDocument(answers[index]?.document_id ?? null);
        if (document !== undefined) found.set(item.id, document);
      });
    } catch (error) {
      console.warn("same-number check failed", error);
    }
    return found;
  }

  /** 같은 번호의 문서가 있는 파일 - 바꿀지 새로 올릴지 물은 뒤에만 보낸다 */
  async function askReplace(item: PickedFile, document: SopDocument) {
    const outcome = await item.bytes;
    if (outcome === null || !outcome.ok) {
      handleUploadUpdate(item.id, { state: "readError", error: outcome?.error });
      return;
    }
    handleUploadUpdate(item.id, { state: "waiting" });
    const answer = await new Promise<ReplaceAnswer>((resolve) => openReplace({ document, fileName: item.name, bytes: outcome.bytes, preview: null, refusal: null, answer: resolve }));
    if (answer === "new") {
      await sendNew([item]);
      return;
    }
    item.bytes = null;
    setUploads((prev) => prev.filter((other) => other.id !== item.id));
  }

  /** 줄의 "고친 파일로 바꾸기"에서 파일을 골랐다 - 읽기를 이 이벤트 안에서 시작한다(K3) */
  async function handleReplaceFile(event: ChangeEvent<HTMLInputElement>) {
    const document = replaceFor.current;
    const files = Array.from(event.target.files ?? []);
    const [picked] = document === null ? [] : pickFiles(files.slice(0, 1), document.side, genId, { maxBytes: docs.maxFileBytes });
    event.target.value = "";
    if (document === null || picked === undefined) return;
    const outcome = await picked.bytes;
    if (outcome === null || !outcome.ok) {
      showToast(t(outcome === null ? "documents.state.tooLarge" : "documents.state.readError"), "error");
      return;
    }
    openReplace({ document, fileName: picked.name, bytes: outcome.bytes, preview: null, refusal: null, answer: null });
  }

  /** 확인 창을 열고 남고 돌아올 수를 센다 - 세는 사이 창을 닫았으면 버린다 */
  function openReplace(asked: PendingReplace) {
    setPendingReplace(asked);
    const settle = (patch: Pick<PendingReplace, "preview" | "refusal">) => setPendingReplace((now) => (now === asked ? { ...asked, ...patch } : now));
    previewReplace(asked.document.id, asked).then(
      (preview) => settle({ preview, refusal: null }),
      (error: unknown) => {
        // 업로드 상자에서 온 파일이 바꿀 것이 못 되면(같은 파일 · 읽지 못함) 묻지 않는다 - 새로 올리는 길이 전처럼 그 줄에 까닭을 남긴다
        if (asked.answer !== null && error instanceof ApiError && UPLOAD_REFUSALS.has(error.rule?.code ?? "")) {
          setPendingReplace((now) => (now === asked ? null : now));
          asked.answer("new");
          return;
        }
        settle({ preview: null, refusal: error });
      },
    );
  }

  /** 파일이 바뀌었다 - 그려 둔 옛 원본을 버리고, 그 문서를 보이던 원본 창은 닫는다(열어 두면 새 이름 아래 옛 글이 남는다) */
  function dropOriginal(documentId: number) {
    forgetOriginal(documentId);
    setOriginalId((now) => (now === documentId ? null : now));
  }

  function closeReplace(answer: ReplaceAnswer) {
    setPendingReplace(null);
    pendingReplace?.answer?.(answer);
  }

  /** 바꾼다 - 그 사이 다른 쓰기가 있었으면(409 revision_conflict) 본 수가 낡았으니 다시 읽고 다시 센다. 그 밖의 거절은 창에 까닭을 보인다 */
  async function replaceNow(asked: PendingReplace) {
    const revision = readBundleRevision(bundleId);
    if (revision === null) return;
    setIsReplacing(true);
    try {
      const out = await replaceDocument(asked.document.id, { bytes: asked.bytes, fileName: asked.fileName, revision });
      setBundleRevision(bundleId, out.bundle_revision);
      docs.putDocument(out.document);
      dropOriginal(asked.document.id);
      // 다른 문서에 매인 다시 확인 수도 달라질 수 있다 - 목록을 다시 읽는다
      docs.reload();
      closeReplace("closed");
      showToast(t("documents.replace.done", { kept: out.mappings_kept, recheck: out.recheck }));
    } catch (error) {
      if (error instanceof ApiError && error.rule?.code === "revision_conflict") {
        await handleWriteError(error);
        openReplace({ ...asked, preview: null, refusal: null });
      } else {
        setPendingReplace({ ...asked, refusal: error });
      }
    } finally {
      setIsReplacing(false);
    }
  }

  /** 이전 파일로 되돌리기 - 바꾼 뒤에 한 일이 사라지니 수를 먼저 보인다 */
  async function handleRevert(document: SopDocument) {
    const asked: PendingRevert = { document, impact: null };
    setPendingRevert(asked);
    try {
      const impact = await getRevertImpact(document.id);
      setPendingRevert((now) => (now === asked ? { document, impact } : now));
    } catch (error) {
      setPendingRevert((now) => (now === asked ? null : now));
      void handleWriteError(error);
    }
  }

  async function revertNow(document: SopDocument) {
    const revision = readBundleRevision(bundleId);
    if (revision === null) return;
    setIsReverting(true);
    try {
      const out = await revertDocument(document.id, { revision });
      setBundleRevision(bundleId, out.bundle_revision);
      docs.putDocument(out.document);
      dropOriginal(document.id);
      docs.reload();
      showToast(t("documents.revert.done"));
    } catch (error) {
      await handleWriteError(error);
    } finally {
      setPendingRevert(null);
      setIsReverting(false);
    }
  }

  /** 쓰기가 거절됐다 - 알리고, 다른 사람이 먼저 고쳤으면(409) 묶음과 목록을 다시 읽는다. 묶음을 다 읽으면 풀린다(다시 읽기 창이 기다린다) */
  function handleWriteError(error: unknown): Promise<void> {
    showToast(humanizeApiError(error, t), "error");
    if (!(error instanceof ApiError && error.status === 409)) return Promise.resolve();
    docs.reload();
    return loadBundle(bundleId);
  }

  async function saveDocument(document: SopDocument, change: Omit<DocumentUpdateInput, "revision">): Promise<boolean> {
    const revision = readBundleRevision(bundleId);
    if (revision === null) return false;
    try {
      const out = await updateDocument(document.id, { revision, ...change });
      setBundleRevision(bundleId, out.bundle_revision);
      docs.putDocument(out.document);
      return true;
    } catch (error) {
      handleWriteError(error);
      return false;
    }
  }

  async function removeDocument(document: SopDocument) {
    const revision = readBundleRevision(bundleId);
    if (revision === null) return;
    setIsDeleting(true);
    try {
      const out = await deleteDocument(document.id, revision);
      setBundleRevision(bundleId, out.bundle_revision);
      docs.removeDocument(document.id);
      setPendingDelete(null);
      showToast(t("documents.deleted"));
    } catch (error) {
      handleWriteError(error);
    } finally {
      setIsDeleting(false);
    }
  }

  /** 옛 꼴 물음의 답 - 닫아도 keep이다. 409면 다시 읽고 한 번 더 보낸다. 그래도 거절되면 이 세션에서 다시 열지 않는다 */
  async function answerSide(document: SopDocument, answer: SideAnswer) {
    setIsAnswering(true);
    try {
      const out = await sendWithConflictRetry(
        (revision) => answerSideQuestion(document.id, { revision, answer }),
        () => readBundleRevision(bundleId),
        () => loadBundle(bundleId),
        (error) => error instanceof ApiError && error.status === 409,
      );
      setBundleRevision(bundleId, out.bundle_revision);
      docs.putDocument(out.document);
      if (answer === "move") showToast(t("documents.sideQuestion.moved"));
    } catch (error) {
      handleWriteError(error);
    } finally {
      setSideQuestions((prev) => finishSideQuestion(prev, document.id));
      setIsAnswering(false);
    }
  }

  /** 지우기 - 그 문서를 가리키는 매핑이 있으면 몇 개가 함께 지워지는지 먼저 묻는다(N2-R10) */
  async function handleDelete(document: SopDocument) {
    try {
      const impact = await getDocumentImpact(document.id);
      if (impact.mappings > 0) setPendingDelete({ document, mappings: impact.mappings });
      else await removeDocument(document);
    } catch (error) {
      handleWriteError(error);
    }
  }

  /** 다시 읽기 - 확인 창을 바로 열고, 남고 지워질 수를 세어 채운다(0이어도 묻는다 - 줄 · 문단을 새로 짓는다). 세는 사이 창을 닫았으면 버린다 */
  async function handleReread(document: SopDocument) {
    const asked: PendingReread = { document, impact: null };
    setPendingReread(asked);
    try {
      const impact = await getRereadImpact(document.id);
      setPendingReread((now) => (now === asked ? { document, impact } : now));
    } catch (error) {
      setPendingReread((now) => (now === asked ? null : now));
      void handleWriteError(error);
    }
  }

  /** 다시 읽기를 쓴다 - 그 줄과 revision만 넣는다. 그 사이 다른 쓰기가 있었으면(409) 본 수가 낡았으니 창을 닫고 다시 읽는다 */
  async function rereadNow(document: SopDocument) {
    const revision = readBundleRevision(bundleId);
    if (revision === null) return;
    setIsRereading(true);
    try {
      const out = await rereadDocument(document.id, { revision });
      setBundleRevision(bundleId, out.bundle_revision);
      docs.putDocument(out.document);
      showToast(t("documents.reread.done"));
    } catch (error) {
      await handleWriteError(error);
    } finally {
      setPendingReread(null);
      setIsRereading(false);
    }
  }

  /** 문단 Excel(줄마다 한 줄, 문단 차례 - 두 쪽 같은 열)을 받는다 */
  function handleParagraphExcel(document: SopDocument) {
    downloadParagraphExcel(bundleId, document.side, document.id, "paragraphs.xlsx")
      .then(({ blob, fileName }) => saveBlob(blob, fileName))
      .catch((error: unknown) => showToast(humanizeApiError(error, t), "error"));
  }

  if (docs.documents === null) {
    if (docs.error !== null) return <LoadError error={docs.error} onRetry={docs.reload} testId="documents-load-error" />;
    return <div className="px-[var(--pad)] py-6" data-testid="documents-loading"><span className="sk h-24" aria-hidden /></div>;
  }
  const documents = docs.documents;
  // 올리는 줄이 다 빈 뒤에 묻는다 - 뒤 파일의 업로드가 revision을 올리는 동안 답하면 409가 난다
  const asking = pickSideQuestion(sideQuestions, documents, isUploading(uploads));
  const originalOf = originalId === null ? undefined : documents.find((document) => document.id === originalId && document.status === "ready");

  return (
    <div className="grid gap-3 px-[var(--pad)] py-4" data-testid="documents-board">
      {documents.length === 0 && uploads.length === 0 && (
        <EmptyState icon={Files} compact testId="documents-empty" title={t("stage.documents.emptyTitle")} body={canWrite ? t("stage.documents.emptyBody") : undefined} />
      )}
      <div className="doc-columns">
        {DOC_SIDES.map((side) => {
          const sideDocs = documents.filter((document) => document.side === side);
          const sideUploads = uploads.filter((item) => item.side === side);
          return (
            // 번호 칸의 폭 - 이 칸에서 가장 긴 번호의 글자 수(고정폭 글꼴이라 ch로 맞는다)
            <section key={side} className="doc-col grid min-w-0 content-start gap-2" style={{ "--doc-no-ch": Math.max(0, ...sideDocs.map((document) => document.doc_no.length)) } as CSSProperties} data-testid={`documents-column-${side}`}>
              <header className="flex min-w-0 items-baseline gap-2">
                <h2 className="text-[15px] font-semibold text-ink">{t(`documents.side.${side}`)}</h2>
                <span className="min-w-0 truncate text-xs text-ink-3">{t("documents.side.hint")}</span>
                <span className="flex-1" />
                <span className="text-xs tabular-nums text-ink-3" data-testid={`documents-count-${side}`}>
                  {t("documents.count", { n: sideDocs.length })}
                </span>
              </header>
              {canWrite && <UploadDropBox side={side} onPick={(files) => handlePick(side, files)} />}
              <ul className="grid gap-1.5" data-edit-scope="" data-testid={`documents-list-${side}`}>
                {sideDocs.map((document) => (
                  <DocumentRow
                    key={document.id}
                    document={document}
                    assignHref={getAssignDocHref(bundleId, document.id)}
                    canWrite={canWrite}
                    canRead={canRead}
                    axisValues={axisValues}
                    canManageAxis={hasPermission(me, "reference.manage")}
                    onSave={(change) => saveDocument(document, change)}
                    onDelete={() => void handleDelete(document)}
                    onParagraphExcel={() => handleParagraphExcel(document)}
                    onOriginal={() => setOriginalId(document.id)}
                    onReread={() => void handleReread(document)}
                    onReplace={() => {
                      replaceFor.current = document;
                      replaceInput.current?.click();
                    }}
                    onRevert={() => void handleRevert(document)}
                  />
                ))}
                {sideUploads.map((item) => (
                  <UploadRow key={item.id} item={item} onDismiss={() => setUploads((prev) => prev.filter((other) => other.id !== item.id))} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <input ref={replaceInput} type="file" accept={DOCX_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden data-testid="documents-replace-input" onChange={(event) => void handleReplaceFile(event)} />
      {pendingReplace && (
        <ReplaceModal
          document={pendingReplace.document}
          fileName={pendingReplace.fileName}
          preview={pendingReplace.preview}
          refusal={pendingReplace.refusal}
          busy={isReplacing}
          onReplace={() => void replaceNow(pendingReplace)}
          onUploadNew={pendingReplace.answer === null ? null : () => closeReplace("new")}
          onClose={() => closeReplace("closed")}
        />
      )}
      {pendingRevert && (
        <ConfirmModal
          title={t("documents.revert.title")}
          target={pendingRevert.impact?.file_name ?? pendingRevert.document.previous?.file_name}
          summary={
            pendingRevert.impact === null ? (
              <p className="text-ink-3" role="status" data-testid="documents-revert-counting">{t("documents.reread.counting")}</p>
            ) : (
              <>
                <p data-testid="documents-revert-body">{t("documents.revert.body", { at: formatKst(pendingRevert.impact.replaced_at) })}</p>
                <p className={pendingRevert.impact.mappings_removed > 0 ? "font-semibold text-warn" : undefined} data-testid="documents-revert-removed">
                  {t("documents.revert.removed", { n: pendingRevert.impact.mappings_removed })}
                </p>
                <p className={pendingRevert.impact.edits > 0 ? "font-semibold text-warn" : undefined} data-testid="documents-revert-edits">{t("documents.revert.edits", { n: pendingRevert.impact.edits })}</p>
                <p data-testid="documents-revert-restored">{t("documents.revert.restored", { n: pendingRevert.impact.mappings_restored })}</p>
              </>
            )
          }
          confirmLabel={t("documents.revert.confirm")}
          confirmIcon={History}
          danger={pendingRevert.impact !== null && (pendingRevert.impact.mappings_removed > 0 || pendingRevert.impact.edits > 0)}
          confirmDisabled={pendingRevert.impact === null}
          busy={isReverting}
          testId="documents-revert-confirm"
          onConfirm={() => void revertNow(pendingRevert.document)}
          onClose={() => setPendingRevert(null)}
        />
      )}
      {asking && <SideQuestionModal key={asking.id} document={asking} busy={isAnswering} onAnswer={(answer) => void answerSide(asking, answer)} />}
      {originalOf && <OriginalModal document={originalOf} onClose={() => setOriginalId(null)} />}
      {pendingReread && (
        <ConfirmModal
          title={t("documents.reread.title")}
          target={pendingReread.document.file_name}
          summary={
            <>
              <p data-testid="documents-reread-body">{t("documents.reread.body")}</p>
              {pendingReread.impact === null ? (
                <p className="text-ink-3" role="status" data-testid="documents-reread-counting">{t("documents.reread.counting")}</p>
              ) : (
                <>
                  <p className={pendingReread.impact.mappings_kept > 0 ? "font-semibold text-ink" : undefined} data-testid="documents-reread-kept">
                    {t("documents.reread.kept", { n: pendingReread.impact.mappings_kept })}
                  </p>
                  <p className={pendingReread.impact.mappings_removed > 0 ? "font-semibold text-warn" : undefined} data-testid="documents-reread-mappings">
                    {t("documents.reread.mappings", { n: pendingReread.impact.mappings_removed })}
                  </p>
                  <p className={pendingReread.impact.edits > 0 ? "font-semibold text-warn" : undefined} data-testid="documents-reread-edits">
                    {t("documents.reread.edits", { n: pendingReread.impact.edits })}
                  </p>
                </>
              )}
            </>
          }
          confirmLabel={t("documents.reread")}
          confirmIcon={RotateCw}
          danger={pendingReread.impact !== null && (pendingReread.impact.mappings_removed > 0 || pendingReread.impact.edits > 0)}
          confirmDisabled={pendingReread.impact === null}
          busy={isRereading}
          testId="documents-reread-confirm"
          onConfirm={() => void rereadNow(pendingReread.document)}
          onClose={() => setPendingReread(null)}
        />
      )}
      {pendingDelete && (
        <ConfirmModal
          title={t("documents.deleteTitle")}
          target={pendingDelete.document.file_name}
          summary={t("documents.deleteSummary", { n: pendingDelete.mappings })}
          confirmLabel={t("documents.delete")}
          confirmIcon={Trash2}
          danger
          busy={isDeleting}
          testId="documents-delete-confirm"
          onConfirm={() => void removeDocument(pendingDelete.document)}
          onClose={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}
