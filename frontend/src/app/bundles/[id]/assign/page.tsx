// Assign 단계 - As-is 번호 묶음마다(문서째 · 줄 하나씩도) To-be 섹션을 고르는 자리. 본문은 components/assign/assign-board.tsx.
"use client";

import { AssignBoard } from "@/components/assign/assign-board";
import { BundleStage } from "@/components/bundles/bundle-stage";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

export default function BundleAssignPage() {
  const bundleId = useRouteBundleId();
  return (
    <BundleStage testId="assign" fill>
      <AssignBoard bundleId={bundleId} />
    </BundleStage>
  );
}
