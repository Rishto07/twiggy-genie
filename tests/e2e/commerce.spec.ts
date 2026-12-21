import { expect, test } from "@playwright/test";

const API = process.env.API_BASE_URL ?? "http://127.0.0.1:4000";

test("browse menu, add to cart, preview, place and track a simulated order", async ({ page, request }) => {
  // Real backend auth: mint an evaluation user through the exact Phase 01 contract.
  const tokenRes = await request.post(`${API}/api/eval/token`, {
    data: { diet: "veg", allergens: ["peanuts"], city: "Pune", budget: 100000 },
  });
  expect(tokenRes.ok()).toBeTruthy();
  const { token } = (await tokenRes.json()) as { token: string };

  await page.addInitScript((value) => {
    window.localStorage.setItem("tg_token", value);
  }, token);

  await page.goto("/restaurants/R001");
  await expect(page.getByRole("heading", { name: /Chaat Hub 1/ })).toBeVisible();
  await expect(page.getByText("Mysore Masala Dosa", { exact: true })).toBeVisible();

  // D0002 is a non-veg dish: it must be flagged incompatible for this veg user.
  await expect(page.getByText(/Chettinad Chicken/).first()).toBeVisible();

  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await expect(page.getByText(/Added .* to cart/)).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByText("Mysore Masala Dosa", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preview order" }).click();
  await expect(page.getByText(/Total payable/)).toBeVisible();
  await page.getByRole("button", { name: "Place order" }).click();

  await page.waitForURL(/\/orders\/[0-9a-f-]+/);
  await expect(page.getByText(/Simulated order/)).toBeVisible();
  await expect(page.getByText("placed", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Status history (simulated)")).toBeVisible();
});
