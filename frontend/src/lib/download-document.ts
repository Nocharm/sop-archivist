// 올린 원본 파일(DOCX)을 받는다 - 원본 보기의 실패 칸과 Preview 판 머리의 받기 단추가 함께 쓴다. 못 받으면 알림으로 알린다.
import { showToast } from "@/components/ui/toast";
import { fetchDocumentFile } from "@/lib/api-documents";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import { saveBlob } from "@/lib/save-file";

export async function downloadDocumentFile(documentId: number, t: TFunc): Promise<void> {
  try {
    const { blob, fileName } = await fetchDocumentFile(documentId);
    saveBlob(blob, fileName ?? `document-${documentId}.docx`);
  } catch (err) {
    showToast(humanizeApiError(err, t), "error");
  }
}
