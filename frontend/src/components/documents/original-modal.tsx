// Documents 문서 줄의 원본 창 - 올린 파일을 종이 모양으로 보기만 한다(As-is · To-be 모두). 배정 화면의 원본 칸과 같은 부품이고 따라가지 않는다 -
// 줄 자료가 없어 Word의 자동 번호 문단은 번호 없이 보인다(부품이 그렇다고 알린다). 창은 화면 높이를 다 쓴다(종이가 제 폭으로 선다).
"use client";

import { Modal } from "@/components/modal";
import { OriginalView } from "@/components/original/original-view";
import type { SopDocument } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";

export function OriginalModal({ document, onClose }: { document: SopDocument; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Modal title={t("original.open")} subtitle={document.file_name} size="sheet" testId="documents-original-modal" onClose={onClose}>
      <OriginalView docId={document.id} testId="documents-original" />
    </Modal>
  );
}
