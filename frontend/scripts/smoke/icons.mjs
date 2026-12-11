// Smoke steps for icons (N06): the Export step's badge menu opens the icon name window, Save names a kind once for every same picture
// (the badge count drops and the line chip shows the name in place), the Export Icon names button, and the admin Icons tab with the template seeds.
// Run through ../pw-smoke-sop.mjs (ONLY="icons:"). Naming bumps the bundle revision, so the naming step makes its own Korean bundle from the
// seed's synthetic As-is (backend scripts/synthetic_asis.py - two Safety icons, one in the Korean line) and deletes it. The first admin step only
// reads; the restore step dismisses one template seed and restores it (and restores it through the API in any case, so the seed stays as it was).

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BACKEND_DIR, BASE, T, callApi, check, findBackendPython, runStep, wait } from "./common.mjs";

const UPLOAD_T = 90000; // 업로드 · 추출(자식 프로세스)이 파일마다 몇 초 걸린다
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ASIS_FILE = "SYNTHETIC_asis_ko_en_interleaved.docx";
const SMOKE_NAME = "SMOKE 안전";

const json = async (response) => response.json();

/** 합성 As-is 하나를 올린 한글 묶음을 만들어 run에 넘기고, 끝나면 지운다(묶음 이름도 함께 지워진다) */
async function withIconBundle(page, run) {
  const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-icons-"));
  let bundleId = null;
  try {
    execFileSync(findBackendPython(), ["-m", "scripts.synthetic_asis", dir], { cwd: BACKEND_DIR, stdio: "pipe" });
    bundleId = (await json(await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke icons", output_lang: "ko", default_justification: "" } }))).id;
    const uploaded = await page.request.fetch(`${BASE}/api/bundles/${bundleId}/documents`, {
      method: "POST",
      headers: { "X-Dev-User": "qa.member" },
      multipart: { side: "asis", file: { name: ASIS_FILE, mimeType: DOCX_TYPE, buffer: readFileSync(join(dir, ASIS_FILE)) } },
      timeout: UPLOAD_T,
    });
    const status = uploaded.ok() ? (await uploaded.json()).document.status : `HTTP ${uploaded.status()}`;
    if (status !== "ready") throw new Error(`smoke document ${ASIS_FILE} was not read: ${status}`);
    await run(bundleId);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (bundleId !== null) {
      const bundle = await json(await callApi(page, "GET", `/bundles/${bundleId}`));
      const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
      check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
    }
  }
}

export async function run() {
  await runStep("icons: Export badge, the step menu opens the name window, Save once, line chip", {}, async ({ page, takeShot }) => {
    await withIconBundle(page, async (bundleId) => {
      const board = await json(await callApi(page, "GET", `/bundles/${bundleId}/icons`));
      const asis = (await json(await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=asis`))).documents;
      const group = asis[0].paragraphs.find((item) => item.label === "7.1" && !item.hidden);
      // 자리 글의 문서 칸은 Excel과 같다 - 문서 번호, 없으면 파일 이름에서 확장자를 뗀 것(이 파일 이름에는 번호가 없다)
      const place = `${asis[0].doc_no || ASIS_FILE.replace(/\.docx$/, "")} › 7.1`;
      const kind = board.kinds.find((item) => item.name === null && item.places.includes(place));
      check("the synthetic As-is has an unnamed icon kind", kind !== undefined && board.unnamed >= 1, JSON.stringify(board.kinds.map((item) => [item.name, item.places])));
      if (kind === undefined) return;

      // 알림은 단계 띠 Export의 배지다(사용자 결정 2026-12-11 Q1 - 같은 항목이 Export 남은 일에 Go와 함께 선다). 배지 수 = 공장 미지정 As-is + 이름 없는 아이콘 종류
      const { axis_undecided_asis: axisUndecided } = await json(await callApi(page, "GET", `/bundles/${bundleId}/mappings`));
      await page.goto(`${BASE}/bundles/${bundleId}/assign`);
      await wait(page, "assign-board");
      const badge = page.locator('[data-testid="stage-nav-export-badge"]');
      await badge.waitFor({ timeout: T });
      check("the Export step's badge counts the unnamed kinds with the plant notice", Number(await badge.getAttribute("data-count")) === board.unnamed + axisUndecided, `${await badge.getAttribute("data-count")} vs ${board.unnamed} + ${axisUndecided}`);
      await page.locator(`[data-testid="assign-para-${group.id}-toggle"]`).click();
      const chip = page.locator(`[data-testid="assign-para-${group.id}-lines"] [data-testid="icon-chip-${kind.md5}"]`);
      await chip.waitFor({ timeout: T });
      check("an unnamed chip is dashed with a question mark", (await chip.getAttribute("data-unnamed")) === "" && (await chip.innerText()).trim() === "?");

      // 단계 띠 Export를 누르면 메뉴(사용자 요청 2026-12-11) - 아이콘 이름 창은 페이지가 아니라 창이고 Save가 저장하고 닫는다
      await page.locator('[data-testid="stage-nav-export"]').click();
      const menuIcons = page.locator('[data-testid="stage-nav-export-menu-icons"]');
      await menuIcons.waitFor({ timeout: T });
      check("the Export step's menu offers Name icons with the unnamed count", Number(await menuIcons.getAttribute("data-count")) === board.unnamed, await menuIcons.getAttribute("data-count"));
      check("the menu offers Choose plants only when plants are undecided", (await page.locator('[data-testid="stage-nav-export-menu-plants"]').count()) === (axisUndecided > 0 ? 1 : 0));
      await menuIcons.click();
      await wait(page, `icons-kind-${kind.md5}`);
      check("the board shows where the kind first appears", (await page.locator(`[data-testid="icons-kind-${kind.md5}-places"]`).innerText()).includes(place));
      await takeShot("icons-board.png");
      await page.locator(`[data-testid="icons-kind-${kind.md5}-name"]`).fill(SMOKE_NAME);
      await page.locator(`[data-testid="icons-kind-${kind.md5}-name"]`).press("Enter"); // Enter는 다음 칸으로 - 저장하지 않는다
      check("typing a name does not save until Save", (await json(await callApi(page, "GET", `/bundles/${bundleId}/icons`))).unnamed === board.unnamed);
      await page.locator('[data-testid="icons-save"]').click();
      await page.locator('[data-testid="icons-modal"]').waitFor({ state: "detached", timeout: T });
      check("Save closes the window", true);
      check("saving the name drops the unnamed count", (await json(await callApi(page, "GET", `/bundles/${bundleId}/icons`))).unnamed === board.unnamed - 1);

      // 배정 화면은 그 자리에서 다시 읽는다 - 배지 수가 하나 줄고(0이면 없고) 줄의 칩이 새 이름이다
      const left = board.unnamed - 1 + axisUndecided;
      if (left > 0) await page.locator(`[data-testid="stage-nav-export-badge"][data-count="${left}"]`).waitFor({ timeout: T });
      else await badge.waitFor({ state: "detached", timeout: T });
      check("the badge count drops after naming", true);
      await page.locator(`[data-testid="assign-para-${group.id}-lines"] [data-testid="icon-chip-${kind.md5}"][data-name="${SMOKE_NAME}"]`).waitFor({ timeout: T });
      check("the line chip shows the new name", (await chip.innerText()).trim() === SMOKE_NAME, await chip.innerText());

      // Export: 카드 수가 같고(남았으면), 이름 붙인 종류는 맨 위 줄 Icon names 창의 접힌 목록에서 고친다
      await page.goto(`${BASE}/bundles/${bundleId}/export`);
      await wait(page, "export-board");
      const card = page.locator('[data-testid="export-remaining-kind-unnamedIcons"]');
      if (board.unnamed - 1 > 0) check("Export's Unnamed icons card has the new count", Number(await card.getAttribute("data-count")) === board.unnamed - 1);
      else check("no Unnamed icons card once every kind is named", (await card.count()) === 0);
      await page.locator('[data-testid="export-icon-names"]').click();
      await wait(page, "icons-board");
      await page.locator('[data-testid="icons-named-toggle"]').click();
      check("the window lists the named kind under the folded list", (await page.locator(`[data-testid="icons-named"] [data-testid="icons-kind-${kind.md5}-name"]`).inputValue()) === SMOKE_NAME);
      await page.locator('[data-testid="icons-save"]').click(); // 고친 것이 없으면 Save는 닫기만
      await page.locator('[data-testid="icons-modal"]').waitFor({ state: "detached", timeout: T });
      await page.goto(`${BASE}/bundles/${bundleId}/assign`);
      await wait(page, "assign-board");
      await page.locator(`[data-testid="assign-para-${group.id}-toggle"]`).click();
      await takeShot("icons-chip.png");
    });
  });

  await runStep("icons: admin dictionary tab shows the template seeds", { devUser: "dev.admin" }, async ({ page, takeShot }) => {
    const admin = await json(await callApi(page, "GET", "/admin/icons", { devUser: "dev.admin" }));
    const seeds = admin.candidates.filter((item) => item.origin === "template");
    check("the seeded WI template gives three Key Symbol candidates", seeds.filter((item) => item.name !== "").length >= 3, JSON.stringify(seeds.map((item) => item.name)));
    await page.goto(`${BASE}/admin?tab=icons`);
    await wait(page, "icons-panel");
    const safety = seeds.find((item) => item.name === "Safety");
    if (safety === undefined) return;
    const row = page.locator(`[data-testid="icons-candidate-${safety.md5}"]`);
    await row.waitFor({ timeout: T });
    check("the candidate's Key Symbol name is filled in", (await page.locator(`[data-testid="icons-candidate-${safety.md5}-name"]`).inputValue()) === "Safety");
    await row.locator("img").waitFor({ timeout: T });
    check("the candidate picture loads", true);
    check("Add to dictionary is ready with a name", await page.locator(`[data-testid="icons-candidate-${safety.md5}-add"]`).isEnabled());
    await takeShot("icons-admin.png");
  });

  await runStep("icons: admin restores a dismissed candidate", { devUser: "dev.admin" }, async ({ page, takeShot }) => {
    const admin = await json(await callApi(page, "GET", "/admin/icons", { devUser: "dev.admin" }));
    const seed = admin.candidates.find((item) => item.origin === "template" && item.name === "Why");
    check("the seeded WI template has the Why candidate", seed !== undefined, JSON.stringify(admin.candidates.map((item) => item.name)));
    if (seed === undefined) return;
    const candidate = page.locator(`[data-testid="icons-candidate-${seed.md5}"]`);
    const dismissed = page.locator(`[data-testid="icons-dismissed-${seed.md5}"]`);
    try {
      await page.goto(`${BASE}/admin?tab=icons`);
      await wait(page, "icons-panel");
      await candidate.waitFor({ timeout: T });
      await page.locator(`[data-testid="icons-candidate-${seed.md5}-dismiss"]`).click();
      await dismissed.waitFor({ timeout: T });
      await candidate.waitFor({ state: "detached", timeout: T });
      check("Dismiss moves the candidate to the dismissed list", true);
      check("the dismissed row keeps the template name", (await page.locator(`[data-testid="icons-dismissed-${seed.md5}-name"]`).innerText()).includes("Why"));
      check("a template seed shows no dismissed-by line", (await page.locator(`[data-testid="icons-dismissed-${seed.md5}-by"]`).count()) === 0);
      await dismissed.locator("img").waitFor({ timeout: T });
      check("the dismissed picture loads", true);
      await takeShot("icons-admin-dismissed.png");
      await page.locator(`[data-testid="icons-dismissed-${seed.md5}-restore"]`).click();
      await candidate.waitFor({ timeout: T });
      await dismissed.waitFor({ state: "detached", timeout: T });
      check("Restore brings it back to the candidates", (await page.locator(`[data-testid="icons-candidate-${seed.md5}-name"]`).inputValue()) === "Why");
    } finally {
      // 화면에서 되돌리지 못했어도 시드 상태로(뺀 것이 아니면 404 - 이미 되돌린 것)
      const after = await json(await callApi(page, "GET", "/admin/icons", { devUser: "dev.admin" }));
      if (after.dismissed.some((item) => item.md5 === seed.md5)) {
        const restored = await callApi(page, "POST", `/admin/icons/${seed.md5}/restore`, { devUser: "dev.admin" });
        check("the smoke restores the dismissed seed through the API", restored.status() === 204, String(restored.status()));
      }
    }
  });
}
