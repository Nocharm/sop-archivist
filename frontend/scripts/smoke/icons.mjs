// Smoke steps for icons (N06): the unnamed-icons notice on Assign opens the icon board, naming a kind once names every same picture
// (the notice count drops and the line chip shows the name), the /bundles/[id]/icons page, and the admin Icons tab with the template seeds.
// Run through ../pw-smoke-sop.mjs (ONLY="icons:"). Naming bumps the bundle revision, so the naming step makes its own Korean bundle from the
// seed's synthetic As-is (backend scripts/synthetic_asis.py - two Safety icons, one in the Korean line) and deletes it. The admin step only reads.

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
  await runStep("icons: notice, board, name once, line chip", {}, async ({ page, takeShot }) => {
    await withIconBundle(page, async (bundleId) => {
      const board = await json(await callApi(page, "GET", `/bundles/${bundleId}/icons`));
      const asis = (await json(await callApi(page, "GET", `/bundles/${bundleId}/asis`))).documents;
      const group = asis[0].groups.find((item) => item.key === "7.1");
      // 자리 글의 문서 칸은 Excel과 같다 - 문서 번호, 없으면 파일 이름에서 확장자를 뗀 것(이 파일 이름에는 번호가 없다)
      const place = `${asis[0].doc_no || ASIS_FILE.replace(/\.docx$/, "")} › 7.1`;
      const kind = board.kinds.find((item) => item.name === null && item.places.includes(place));
      check("the synthetic As-is has an unnamed icon kind", kind !== undefined && board.unnamed >= 1, JSON.stringify(board.kinds.map((item) => [item.name, item.places])));
      if (kind === undefined) return;

      await page.goto(`${BASE}/bundles/${bundleId}/assign`);
      await wait(page, "assign-board");
      const notice = page.locator('[data-testid="assign-icons-notice"]');
      check("the notice counts the unnamed kinds", Number(await notice.getAttribute("data-count")) === board.unnamed, await notice.getAttribute("data-count"));
      await page.locator(`[data-testid="assign-group-${group.id}-toggle"]`).click();
      const chip = page.locator(`[data-testid="assign-group-${group.id}-lines"] [data-testid="icon-chip-${kind.md5}"]`);
      await chip.waitFor({ timeout: T });
      check("an unnamed chip is dashed with a question mark", (await chip.getAttribute("data-unnamed")) === "" && (await chip.innerText()).trim() === "?");

      await page.locator('[data-testid="assign-icons-notice-open"]').click();
      await wait(page, "assign-icons-modal");
      await wait(page, `icons-kind-${kind.md5}`);
      check("the board shows where the kind first appears", (await page.locator(`[data-testid="icons-kind-${kind.md5}-places"]`).innerText()).includes(place));
      await takeShot("icons-board.png");
      await page.locator(`[data-testid="icons-kind-${kind.md5}-input"]`).fill(SMOKE_NAME);
      await page.locator(`[data-testid="icons-kind-${kind.md5}-save"]`).click();
      await page.locator(`[data-testid="icons-board"][data-unnamed="${board.unnamed - 1}"]`).waitFor({ timeout: T });
      check("saving the name drops the unnamed count on the board", true);
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="assign-icons-modal"]').waitFor({ state: "detached", timeout: T });

      if (board.unnamed - 1 > 0) {
        await page.locator(`[data-testid="assign-icons-notice"][data-count="${board.unnamed - 1}"]`).waitFor({ timeout: T });
      } else {
        await notice.waitFor({ state: "detached", timeout: T });
      }
      check("the notice count drops after closing the board", true);
      await page.locator(`[data-testid="assign-group-${group.id}-lines"] [data-testid="icon-chip-${kind.md5}"][data-name="${SMOKE_NAME}"]`).waitFor({ timeout: T });
      check("the line chip shows the new name", (await chip.innerText()).trim() === SMOKE_NAME, await chip.innerText());
      await takeShot("icons-chip.png");

      await page.goto(`${BASE}/bundles/${bundleId}/icons`);
      await wait(page, "icons-board");
      await page.locator('[data-testid="icons-named-toggle"]').click();
      check("the icons page lists the named kind under the folded list", (await page.locator(`[data-testid="icons-named"] [data-testid="icons-kind-${kind.md5}-name"]`).innerText()) === SMOKE_NAME);
    });
  });

  await runStep("icons: admin dictionary tab shows the template seeds", { devUser: "dev.admin" }, async ({ page, takeShot }) => {
    const admin = await json(await callApi(page, "GET", "/admin/icons", { devUser: "dev.admin" }));
    const seeds = admin.candidates.filter((item) => item.origin === "template");
    check("the seeded WI template gives three Key Symbol candidates", seeds.filter((item) => item.name_en !== "").length >= 3, JSON.stringify(seeds.map((item) => item.name_en)));
    await page.goto(`${BASE}/admin?tab=icons`);
    await wait(page, "icons-panel");
    const safety = seeds.find((item) => item.name_en === "Safety");
    if (safety === undefined) return;
    const row = page.locator(`[data-testid="icons-candidate-${safety.md5}"]`);
    await row.waitFor({ timeout: T });
    check("the candidate's English name is filled in", (await page.locator(`[data-testid="icons-candidate-${safety.md5}-en"]`).inputValue()) === "Safety");
    await row.locator("img").waitFor({ timeout: T });
    check("the candidate picture loads", true);
    check("Add to dictionary is ready with a name", await page.locator(`[data-testid="icons-candidate-${safety.md5}-add"]`).isEnabled());
    await takeShot("icons-admin.png");
  });
}
