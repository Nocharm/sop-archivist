// 화면 스모크(Playwright + 시스템 Chrome) - 묶음 목록, New bundle 창, 묶음 안 단계 띠(Documents · Assign · Export), 구성원, 권한 없는 사람, Documents(업로드 · 고치기 · 지우기),
// Assign(보내기 · 되돌리기 · 1:다 · 여러 개 · 줄 · 문서째 · 다른 사람의 변경 뒤 이어 보내기), Icons(알림 → 판 → 이름 붙이기 → 줄 칩 · 관리 탭), Export(남은 일 → Go → 돌아오기 · 시트 탭 셋 · Excel 받기).
// 전제: backend/에서 reset_db → seed_v2_demo(합성 묶음 둘: ko 하나 · en 하나, owner qa.member, 묶음마다 데모 문서 셋) 직후, backend를
//   AUTH_MODE=dev DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin 으로 8777에, frontend 3777. 만든 것은 시나리오 안에서 지운다.
// 실행(frontend/ 에서): QUIET=1 ONLY="bundles:" node scripts/pw-smoke-sop.mjs   환경 변수: BASE_URL, CHROME_PATH
// 워크트리는 scripts/dev-worktree.sh(저장소 루트)로 띄우면 시드 지문이 적혀, DB가 시드 뒤 바뀌었으면 처음에 멈춘다(DIRTY_DB_OK=1이면 그대로 돈다)
// ONLY="이름 조각,…"이면 이름에 그 조각이 든 단계만 돈다. 묶음 id를 잡는 첫 단계("bundle list")는 늘 함께 돈다. 화면 하나만 보려면 이름 머리로 고른다: ONLY="bundles:"
// QUIET=1이면 통과한 줄을 찍지 않는다 - 실패한 줄과 마지막 한 줄(통과 수·실패 수)만 나온다.
// 평소(변경마다)는 고친 화면만: QUIET=1 ONLY="<화면>" node scripts/pw-smoke-sop.mjs  — 전부 돌리는 것은 dev→main 정식 업데이트 전, 또는 여러 화면이 같이 쓰는 것(공용 부품·API 층·이 스크립트의 틀)을 고쳤을 때만이고 FULL=1을 붙여야 돈다(사용자 결정 2026-11-16, ONLY도 FULL도 없으면 멈춘다).
// 실패한 단계 이름은 .dev/smoke-failed.txt에 남는다. 고친 뒤에는 scripts/dev-worktree.sh reset → QUIET=1 ONLY_FAILED=1 node scripts/pw-smoke-sop.mjs 로 그 단계만 다시 돈다.
// playwright-core는 저장소 의존성이 아니다: `npm i --no-save playwright-core` (package.json 불변)
// Steps live in ./smoke/<screen>.mjs (bundles · documents · assign · practice · icons · export · admin · notices) and shared parts in ./smoke/common.mjs.
// 새 단계는 그 화면 파일의 run() 안에 넣는다(새 화면은 새 파일을 만들어 아래에 한 줄). 한 화면만 쓰는 도우미는 그 파일에, 두 화면 이상이 쓰는 것만 common.mjs에 둔다. 화면 순서는 아래 차례로 돈다.

import { browser, checkSeedFingerprint, failures, passes, runSetup, saveFailedSteps } from "./smoke/common.mjs";
import { run as runAdmin } from "./smoke/admin.mjs";
import { run as runBundles } from "./smoke/bundles.mjs";
import { run as runAssign } from "./smoke/assign.mjs";
import { run as runDocuments } from "./smoke/documents.mjs";
import { run as runExport } from "./smoke/export.mjs";
import { run as runIcons } from "./smoke/icons.mjs";
import { run as runNotices } from "./smoke/notices.mjs";
import { run as runPractice } from "./smoke/practice.mjs";

await checkSeedFingerprint();
await runSetup();
await runBundles();
await runDocuments();
await runAssign();
await runPractice();
await runIcons();
await runExport();
await runAdmin();
await runNotices();

await browser.close();
saveFailedSteps();
console.log(failures === 0 ? `\nALL PASS (${passes})` : `\n${failures} check(s) FAILED, ${passes} passed`);
process.exit(failures === 0 ? 0 : 1);
