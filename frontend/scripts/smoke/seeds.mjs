// Smoke steps for the answer-sheet seeds and the recommendation check (N13): Admin › Seeds creates a seed bundle, the synthetic documents
// go up, the synthetic answer sheet (layout A) previews with its role columns, Import shows the counts the generator expects, and
// Admin › Recommendation check runs the text column for that bundle. "seeds:ai …" (the AI column, and one check over two bundles as one
// top bar line) runs only when the backend has the AI section rank on
// (AI_ENABLED + AI_SECTION_RANK_ENABLED against the fake AI, frontend/scripts/fake-ai-server.mjs) - with it off it prints a skip line.
// Run through ../pw-smoke-sop.mjs (ONLY="seeds:"). Every step makes its own seed bundle from the generator's synthetic files
// (backend scripts/synthetic_answer_sheets.py - never a real answer sheet, G11) and deletes it, so the seeded bundles keep their fingerprint.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BACKEND_DIR, BASE, T, callApi, check, findBackendPython, runStep, wait } from "./common.mjs";

const ADMIN = "dev.admin"; // APP_SYSADMINS - reference.manage를 가진다
const UPLOAD_T = 90000; // 업로드 · 추출(자식 프로세스)이 파일마다 몇 초 걸린다
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const SEED_DOCS = [
  ["SYNTHETIC_SOP-QA-0114 Balance check v1.0.docx", "asis"],
  ["SYNTHETIC_tobe_WI-QA-0201.docx", "tobe"],
  ["SYNTHETIC_tobe_SOP-QA-0101.docx", "tobe"],
];
const SHEET_A = "SYNTHETIC_answer_layoutA.xlsx";
const SMOKE_TITLE = "SYNTHETIC smoke seed";

const json = async (response) => response.json();

/** 관리 화면에서 씨앗 묶음을 만들고 합성 문서를 올린 뒤 run에 넘기고, 끝나면 지운다 */
async function withSeedBundle(page, run) {
  const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-seeds-"));
  let seedId = null;
  try {
    execFileSync(findBackendPython(), ["-m", "scripts.synthetic_answer_sheets", dir], { cwd: BACKEND_DIR, stdio: "pipe" });
    const expected = JSON.parse(readFileSync(join(dir, "expected_counts.json"), "utf8"));
    await page.goto(`${BASE}/admin?tab=seeds`);
    await wait(page, "seeds-panel");
    await page.locator('[data-testid="seeds-new-title"]').fill(SMOKE_TITLE);
    check("Create waits for an output language", await page.locator('[data-testid="seeds-new-submit"]').isDisabled());
    await page.locator('[data-testid="seeds-new-lang"]').click();
    await page.locator('[data-testid="seeds-new-lang-option-en"]').click();
    const created = page.waitForResponse((response) => response.url().endsWith("/api/admin/seeds") && response.request().method() === "POST");
    await page.locator('[data-testid="seeds-new-submit"]').click();
    seedId = (await (await created).json()).id;
    await wait(page, `seeds-row-${seedId}`);
    check("the new seed bundle is listed", true);
    for (const [name, side] of SEED_DOCS) {
      const uploaded = await page.request.fetch(`${BASE}/api/bundles/${seedId}/documents`, {
        method: "POST",
        headers: { "X-Dev-User": ADMIN },
        multipart: { side, file: { name, mimeType: DOCX_TYPE, buffer: readFileSync(join(dir, name)) } },
        timeout: UPLOAD_T,
      });
      const status = uploaded.ok() ? (await uploaded.json()).document.status : `HTTP ${uploaded.status()}`;
      if (status !== "ready") throw new Error(`smoke document ${name} was not read: ${status}`);
    }
    await run({ seedId, dir, expected });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (seedId !== null) {
      const seed = (await json(await callApi(page, "GET", "/admin/seeds", { devUser: ADMIN }))).seeds.find((item) => item.id === seedId);
      // 화면의 Delete로 이미 지웠으면 그대로 둔다
      if (seed !== undefined) {
        const deleted = await callApi(page, "DELETE", `/admin/seeds/${seedId}?revision=${seed.revision}`, { devUser: ADMIN });
        check("the smoke seed bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  }
}

/** 정답표 A를 골라 미리보기 창을 열고 Import까지 - 결과 창을 닫지 않고 돌아온다 */
async function importSheet(page, seedId, dir) {
  await page.goto(`${BASE}/admin?tab=seeds`);
  await wait(page, `seeds-row-${seedId}-import`);
  const chooser = page.waitForEvent("filechooser");
  await page.locator(`[data-testid="seeds-row-${seedId}-import"]`).click();
  await (await chooser).setFiles(join(dir, SHEET_A));
  await wait(page, "seeds-import-modal");
  await page.locator('[data-testid="seeds-import-submit"]').click();
  await wait(page, "seeds-result");
}

export async function run() {
  await runStep("seeds: new seed bundle, answer sheet preview, Import counts, check Run", { devUser: ADMIN }, async ({ page, takeShot }) => {
    await withSeedBundle(page, async ({ seedId, dir, expected }) => {
      await page.goto(`${BASE}/admin?tab=seeds`);
      await wait(page, `seeds-row-${seedId}-docs`);
      check("the row counts the uploaded documents", (await page.locator(`[data-testid="seeds-row-${seedId}-docs"]`).innerText()).includes("1"));
      const chooser = page.waitForEvent("filechooser");
      await page.locator(`[data-testid="seeds-row-${seedId}-import"]`).click();
      await (await chooser).setFiles(join(dir, SHEET_A));
      await wait(page, "seeds-import-modal");
      check("the header row is found", (await page.locator('[data-testid="seeds-header-row"]').innerText()).includes("6"));
      check("the To-be document column shows its first value", (await page.locator('[data-testid="seeds-role-tobe_doc-value"]').innerText()).trim() === "WI-QA-0201");
      check("the To-be step column shows the line-letter form", (await page.locator('[data-testid="seeds-role-tobe_step-value"]').innerText()).trim() === "C (Chapter 1, 1.1)"); // 합성 정답표의 글자 행은 그 섹션에 없는 글자(C) - 묶음 없음 → 섹션 + 메모 길을 지킨다(1차 G5, 있는 글자는 test_seeds_api)
      check("no issue is raised for the synthetic layout", (await page.locator('[data-testid^="seeds-issue-"]').count()) === 0);
      await takeShot("seeds-preview.png");
      await page.locator('[data-testid="seeds-import-submit"]').click();
      await wait(page, "seeds-result");
      for (const [key, value] of Object.entries(expected)) {
        const count = Number(await page.locator(`[data-testid="seeds-count-${key}"]`).getAttribute("data-count"));
        check(`Import count ${key} is what the generator expects`, count === value, `${count} != ${value}`);
      }
      check("the unmatched rows are listed", (await page.locator('[data-testid^="seeds-unmatched-"]').count()) === expected.unmatched_doc + expected.unmatched_asis + expected.unmatched_tobe);
      await takeShot("seeds-result.png");
      await page.locator('[data-testid="seeds-result-close"]').click();
      await page.locator(`[data-testid="seeds-row-${seedId}-last-import"][data-matched="${expected.matched}"]`).waitFor({ timeout: T });
      check("the row shows the last import", true);

      await page.goto(`${BASE}/admin?tab=eval`);
      await wait(page, `eval-row-${seedId}-pick`);
      await page.locator(`[data-testid="eval-row-${seedId}-pick"]`).click();
      const ran = page.waitForResponse((response) => response.url().endsWith("/api/admin/eval/runs"));
      await page.locator('[data-testid="eval-run"]').click();
      check("Run is accepted", (await ran).ok());
      const listed = (await json(await callApi(page, "GET", "/admin/eval", { devUser: ADMIN }))).bundles.find((item) => item.id === seedId);
      const textRun = listed?.text_runs[0];
      check("the text column is counted at once", textRun !== undefined && textRun.state === "done" && textRun.n > 0, JSON.stringify(textRun));
      await page.locator(`[data-testid="eval-row-${seedId}-top1"][data-value="${textRun?.top1 ?? ""}"]`).waitFor({ timeout: T });
      check("the table shows the counted numbers", (await page.locator(`[data-testid="eval-row-${seedId}-n"]`).innerText()).trim() === String(textRun?.n));
      check("the adoption shows the seed share", (await page.locator(`[data-testid="eval-row-${seedId}-adoption"]`).innerText()).trim().endsWith("100%"));
      await takeShot("seeds-eval.png");

      // 지우기는 확인 창을 거친다 — 지워질 매핑 수가 보이고, 확인하면 줄이 사라진다
      const seed = (await json(await callApi(page, "GET", "/admin/seeds", { devUser: ADMIN }))).seeds.find((item) => item.id === seedId);
      await page.goto(`${BASE}/admin?tab=seeds`);
      await page.locator(`[data-testid="seeds-row-${seedId}-delete"]`).click();
      await wait(page, "seeds-delete-confirm");
      check("Delete asks first and shows the mapping count", (await page.locator('[data-testid="seeds-delete-confirm"]').innerText()).includes(String(seed?.n_mappings)), String(seed?.n_mappings));
      await page.locator('[data-testid="seeds-delete-confirm-confirm"]').click();
      await page.locator(`[data-testid="seeds-row-${seedId}"]`).waitFor({ state: "detached", timeout: T });
      check("the confirmed delete removes the row", true);
    });
  });

  // 추천 점검 AI 칸(N13-AC5) - 가짜 AI가 켜진 개발 스택에서만. Run 뒤 rank_eval 덩이가 뒤에서 돌고 끝나면 숫자만 남는다
  await runStep("seeds:ai the recommendation check AI column finishes with numbers and shows as one top bar line", { devUser: ADMIN }, async ({ page, takeShot }) => {
    const probe = await json(await callApi(page, "GET", "/admin/eval", { devUser: ADMIN }));
    if (!probe.ai_enabled) {
      console.log("SKIP seeds:ai - the AI section rank is off (AI_ENABLED + AI_SECTION_RANK_ENABLED with the fake AI turn it on)");
      return;
    }
    await withSeedBundle(page, async ({ seedId, dir }) => {
      await importSheet(page, seedId, dir);
      await page.goto(`${BASE}/admin?tab=eval`);
      await wait(page, `eval-row-${seedId}-pick`);
      // 시드의 데모 묶음(확정 매핑이 있다) 하나를 함께 골라 점검 한 번이 여러 묶음에 걸치게 한다 - 수정안 B4
      const otherId = (await json(await callApi(page, "GET", "/admin/eval", { devUser: ADMIN }))).bundles.find((item) => item.id !== seedId)?.id;
      check("another bundle with mappings can join the check", otherId !== undefined);
      await page.locator(`[data-testid="eval-row-${seedId}-pick"]`).click();
      await page.locator(`[data-testid="eval-row-${otherId}-pick"]`).click();
      await page.locator('[data-testid="eval-run"]').click();
      // 실행기 주기(2초) · 상단 바 폴러(3초)를 지나 덩이가 끝나면 지문이 바뀌어 표를 다시 읽는다
      await page.locator(`[data-testid="eval-row-${seedId}-ai"][data-state="done"]`).waitFor({ timeout: 4 * T });
      const listed = (await json(await callApi(page, "GET", "/admin/eval", { devUser: ADMIN }))).bundles.find((item) => item.id === seedId);
      const aiRun = listed?.ai_runs[0];
      check("the AI column counted the same groups as the text column", aiRun !== undefined && aiRun.n === listed.text_runs[0].n, JSON.stringify(aiRun));
      // 점검 한 번(묶음 둘)은 상단 바에서 요청 한 줄 - "2 bundles" 머리 아래
      const latest = (await json(await callApi(page, "GET", "/ai/jobs/recent", { devUser: ADMIN }))).requests.find((item) => item.kind === "rank_eval");
      check("one check over two bundles is one request", latest?.bundles === 2, JSON.stringify(latest));
      const group = `ai-jobs-bundles-${latest?.request_id}`;
      await page.locator('[data-testid="top-bar-ai"]').click();
      await wait(page, group);
      const line = await page.locator(`[data-testid="${group}"]`).innerText();
      const lines = await page.locator(`[data-testid="${group}"] [role="menuitem"]`).count();
      check("the top bar shows the check as one line under 2 bundles", line.includes("2 bundles") && line.includes("Recommendation check") && lines === 1, `${lines} · ${line}`);
      await page.keyboard.press("Escape");
      await takeShot("seeds-eval-ai.png");
    });
  });
}
