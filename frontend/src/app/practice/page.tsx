// Assign 연습 - 예시 문서로 한 바퀴 따라 해 보는 화면. `?from=<bundle id>`는 끝나고 돌아갈 Bundle이다. 본문은 components/practice/practice-desk.tsx.
"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { PracticeDesk } from "@/components/practice/practice-desk";

function PracticeFromAddress() {
  return <PracticeDesk from={useSearchParams().get("from")} />;
}

export default function PracticePage() {
  return (
    <Suspense fallback={null}>
      <PracticeFromAddress />
    </Suspense>
  );
}
