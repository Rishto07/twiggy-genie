import { expect, test } from "@playwright/test";

import fs from "node:fs";
import path from "node:path";

const uniqueEmail = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
function dotenvHasKey(): boolean {
  try {
    const env = fs.readFileSync(path.resolve(process.cwd(), ".env"), "utf8");
    return /^(LLM_API_KEY|GEMINI_API_KEY|GROQ_API_KEY|OPENAI_API_KEY|OPENROUTER_API_KEY)=.+$/m.test(env);
  } catch {
    return false;
  }
}
const hasLlmKey =
  Boolean(
    process.env.LLM_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.GROQ_API_KEY ||
      process.env.OPENAI_API_KEY ||
      process.env.OPENROUTER_API_KEY,
  ) || dotenvHasKey();

test("register (cookie session) → set veg profile → browse menu → add → preview → place → track", async ({ page }) => {
  const email = uniqueEmail();
  await page.goto("/register");
  await page.getByLabel(/Display name/).fill("E2E User");
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/profile|\/genie/);

  // Session is the httpOnly cookie — no token in web storage.
  const stored = await page.evaluate(() => window.localStorage.length);
  expect(stored).toBe(0);

  // Set vegetarian profile so incompatibilities are flagged.
  await page.goto("/profile");
  await page.getByRole("button", { name: /Vegetarian/ }).click();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText(/Food safety preferences saved/i)).toBeVisible();

  await page.goto("/restaurants/R001");
  await expect(page.getByRole("heading", { name: /Chaat Hub 1/ })).toBeVisible();
  await expect(page.getByText("Mysore Masala Dosa", { exact: true })).toBeVisible();
  await expect(page.getByText(/Chettinad Chicken/).first()).toBeVisible();

  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await expect(page.getByText(/Added .* to cart/)).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByText("Mysore Masala Dosa", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preview order" }).click();
  await expect(page.getByText(/Total payable/)).toBeVisible();
  await page.getByRole("button", { name: /Confirm & place/i }).click();

  await page.waitForURL(/\/orders\/[0-9a-f-]+/);
  await expect(page.getByText(/Simulated delivery timeline/i)).toBeVisible();
  await expect(page.getByText(/placed/i).first()).toBeVisible();

  // Persistence across reload via cookie session.
  await page.reload();
  await expect(page.getByText(/Simulated delivery timeline/i)).toBeVisible();
});

test("genie page without LLM configuration shows an honest error (no fake reply)", async ({ page }) => {
  test.skip(hasLlmKey, "LLM key configured — live behaviour differs by design");
  await page.goto("/register");
  await page.getByLabel(/Email/).fill(uniqueEmail());
  await page.getByLabel(/Password/).fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/profile|\/genie/);
  await page.goto("/genie");
  await page.getByLabel(/Message Genie/).fill("Find me Jain lunch");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/not configured/i)).toBeVisible({ timeout: 15000 });
  await page.goto("/orders");
  await expect(page.getByText(/No orders yet/)).toBeVisible();
});
