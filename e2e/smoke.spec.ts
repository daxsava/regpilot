import { expect, test } from "@playwright/test";

test("home page loads with disclaimer and navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("does not give legal advice")).toBeVisible();
  for (const name of ["Obligations", "Updates", "Accuracy"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
});

for (const [path, heading] of [
  ["/obligations", "Obligations by entity type"],
  ["/updates", "What changed"],
  ["/accuracy", "Measured accuracy"],
] as const) {
  test(`${path} renders with the disclaimer`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("does not give legal advice")).toBeVisible();
  });
}

test("ask API rejects invalid input", async ({ request }) => {
  const res = await request.post("/api/ask", { data: { question: "Hi" } });
  expect(res.status()).toBe(400);
});
