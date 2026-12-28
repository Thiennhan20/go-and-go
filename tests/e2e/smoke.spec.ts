import { expect, test } from "@playwright/test";

test.describe("Smoke checks", () => {
  test("lobby renders app branding without uncaught page errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page.getByText("Đi Đâu Đây", { exact: true }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("login page renders email and password fields", async ({ page }) => {
    const res = await page.goto("/login");
    expect(res?.status()).toBe(200);
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test("feed page loads with HTTP 200", async ({ page }) => {
    const res = await page.goto("/feed");
    expect(res?.status()).toBe(200);
  });

  test("unauthenticated /admin returns stealth 404", async ({ request }) => {
    const res = await request.get("/admin", { maxRedirects: 0 });
    expect(res.status()).toBe(404);
  });

  test("/api/health responds with status JSON and no-store cache header", async ({ request }) => {
    const res = await request.get("/api/health");
    expect([200, 503]).toContain(res.status());
    const cacheControl = res.headers()["cache-control"] ?? "";
    expect(cacheControl).toContain("no-store");
    const json = (await res.json()) as {
      status?: string;
      checks?: { storage?: string };
    };
    expect(["ok", "degraded", "unhealthy"]).toContain(json.status);
    if (json.checks?.storage !== undefined) {
      expect(["ok", "degraded", "unconfigured", "error"]).toContain(json.checks.storage);
    }
  });

  test("robots.txt and sitemap.xml are served cleanly", async ({ request }) => {
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain("sitemap.xml");

    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).toContain("<urlset");
    expect(sitemapText).toContain("/feed");
  });

  test("authenticated admin flow (env-gated)", async ({ page }) => {
    const email = process.env.E2E_ADMIN_EMAIL;
    const password = process.env.E2E_ADMIN_PASSWORD;
    test.skip(!email || !password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run.");

    await page.goto("/login");
    await page.locator('input[type="email"]').fill(email!);
    await page.locator('input[type="password"]').fill(password!);
    await page.locator('button[type="submit"]').click();

    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByText("Tổng quan")).toBeVisible();
  });
});

