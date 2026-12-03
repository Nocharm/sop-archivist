// 묶음 첫 화면 = Documents 단계 - As-is · To-be 문서를 올리고(끌어 놓기 · 여러 파일) 번호 · 판 · 제목 · 종류를 고치고 지우는 자리.
"use client";

import { BundleStage } from "@/components/bundles/bundle-stage";
import { DocumentsBoard } from "@/components/documents/documents-board";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

export default function BundleDocumentsPage() {
  const bundleId = useRouteBundleId();
  return (
    <BundleStage testId="documents">
      <DocumentsBoard bundleId={bundleId} />
    </BundleStage>
  );
}
