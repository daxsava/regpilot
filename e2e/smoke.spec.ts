import { expect, test } from "@playwright/test";

test("home page loads with disclaimer and navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("does not give legal advice")).toBeVisible();
  for (const name of ["Obligations", "Updates", "Accuracy"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
});
