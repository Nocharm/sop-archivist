// Assign 단계 - As-is 번호 묶음마다(문서째 · 줄 하나씩도) To-be 섹션을 고르는 자리. 본문은 components/assign/assign-board.tsx.
// 주소의 `?paragraph=<id>`(내보내기 화면 남은 일의 Go)는 그 As-is 문단을 고른 채, `?doc=<id>`(Documents 행)는 그 문서를 연 채,
// `?tobe=<id>`(As-is가 "-"인 Excel 행)는 그 To-be 문단을 보인 채 연다. `?tab=new` · `?tab=decided`는 New 탭의 남은 것 · 정한 것으로(lib/assign-model.ts `readStartView`).
// 처음 들어온 사람에게는 예시 문서로 해 보는 연습(/practice)을 한 번 권한다.
"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { AssignBoard } from "@/components/assign/assign-board";
import { BundleStage } from "@/components/bundles/bundle-stage";
import { PracticeInvite } from "@/components/practice/practice-invite";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

function AssignFromAddress({ bundleId }: { bundleId: number }) {
  const params = useSearchParams();
  return <AssignBoard bundleId={bundleId} start={{ paragraph: params.get("paragraph"), doc: params.get("doc"), tobe: params.get("tobe"), tab: params.get("tab") }} />;
}

export default function BundleAssignPage() {
  const bundleId = useRouteBundleId();
  return (
    <BundleStage testId="assign" fill readsContent>
      {/* 주소의 ?paragraph= · ?doc= · ?tobe= · ?tab=을 읽는다(useSearchParams) - 미리 그리는 틀이 그 읽기를 기다리게 */}
      <Suspense fallback={null}>
        <AssignFromAddress bundleId={bundleId} />
      </Suspense>
      <PracticeInvite bundleId={bundleId} />
    </BundleStage>
  );
}
