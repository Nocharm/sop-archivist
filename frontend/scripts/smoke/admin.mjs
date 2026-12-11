// Smoke steps for the admin Usage tab: six counts, the two charts, the two log tabs and the Recording settings window (opened and closed, nothing saved).
// Run through ../pw-smoke-sop.mjs (ONLY="admin:"). dev.admin is the sysadmin (system.view + permission.manage). Only reads - the seed stays as it was.

import { BASE, check, runStep, wait } from "./common.mjs";

const KPI_KEYS = ["active_users", "mapping_saves", "uploads", "exports", "errors", "slow"];

export async function run() {
  await runStep("admin: usage tab", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=usage`);
    await wait(page, "usage-kpis");
    const tiles = await page.locator('[data-testid^="usage-kpi-"]:not([data-testid$="-delta"])').evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    check("six counts", KPI_KEYS.every((key) => tiles.includes(`usage-kpi-${key}`)) && tiles.length === KPI_KEYS.length, tiles.join(","));
    check("both charts show", (await page.locator('[data-testid="usage-daily"]').isVisible()) && (await page.locator('[data-testid="usage-features"]').isVisible()));
    // 앞 요청들이 기록돼 오늘 활동한 사람이 적어도 하나(지금 이 사람)
    check("today counts the viewer", Number(await page.locator('[data-testid^="usage-daily-"]').last().getAttribute("data-value")) >= 1);

    await page.locator('[data-testid="usage-logs-tab-problems"]').click();
    await page.locator('[data-testid="usage-requests-table"], [data-testid="usage-requests-empty"]').first().waitFor();
    await page.locator('[data-testid="usage-logs-tab-writes"]').click();
    await page.locator('[data-testid="usage-writes-table"], [data-testid="usage-writes-empty"]').first().waitFor();
    check("both log tabs open", (await page.locator('[data-testid="usage-logs-tab-writes"]').getAttribute("aria-selected")) === "true");

    await page.locator('[data-testid="usage-recording-open"]').click();
    await wait(page, "usage-recording");
    check("the settings window lists the three groups", (await page.locator('[data-testid^="usage-recording-"][data-testid$="problems"], [data-testid="usage-recording-write"], [data-testid="usage-recording-read"]').count()) >= 3);
    await page.locator('[data-testid="usage-recording-cancel"]').click();
    await page.locator('[data-testid="usage-recording"]').waitFor({ state: "detached" });
    check("the settings window closes without saving", (await page.locator('[data-testid="usage-off-band"]').count()) === 0);
  });
}
