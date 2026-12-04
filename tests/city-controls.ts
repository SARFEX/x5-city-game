import type { Page } from "@playwright/test";
import type { StopId } from "../src/game/shift";

const labels: Record<StopId, string> = {
  warehouse: "Склад X5",
  store: "Пятёрочка",
  oksana: "Оксана",
  tamara: "Тамара",
  lera: "Лера",
  ruslan: "Руслан",
  pavel: "Павел Ильич",
};

export async function chooseStop(page: Page, destination: StopId) {
  await page.locator("#orders-toggle:visible, #change-stop:visible").click();
  await page
    .getByRole("dialog", { name: "Куда едем?" })
    .getByRole("button", { name: new RegExp(`^${labels[destination]} `) })
    .click();
}
