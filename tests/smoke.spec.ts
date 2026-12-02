import { expect, test } from "@playwright/test";

test("техническая сцена запускается и обрабатывает касание", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });

  await page.goto("/");

  const canvas = page.locator("#game canvas");
  const status = page.getByRole("status");
  await expect(canvas).toBeInViewport({ ratio: 0.99 });
  await expect(status).toHaveText("Коснитесь круга.");

  await canvas.tap();
  await expect(status).toHaveText("Касания: 1");
  expect(errors).toEqual([]);
});
