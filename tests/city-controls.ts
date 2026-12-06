import { expect, type Page } from "@playwright/test";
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

export async function openDeliveryBrief(page: Page) {
  await page.getByRole("button", { name: "Посмотреть", exact: true }).click();
  const brief = page.locator("#delivery-brief");
  await expect(brief).toBeVisible();
  return brief;
}

export async function openDeparture(page: Page, destination: StopId) {
  const brief =
    destination === "warehouse" || destination === "store"
      ? null
      : await openDeliveryBrief(page);
  const eta = brief
    ? brief.locator("#delivery-brief-arrival")
    : page.locator("#depart-eta");
  await expect(eta).toHaveAttribute("datetime", /^\d{2}:\d{2}:\d{2}$/);
  return {
    arrival: (await eta.getAttribute("datetime")) ?? "",
    button: brief
      ? brief.locator("#delivery-brief-confirm")
      : page.locator("#depart"),
    brief,
  };
}

export async function previewArrival(page: Page, destination: StopId) {
  const { arrival, brief } = await openDeparture(page, destination);
  await brief?.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.locator("#scene-status")).toHaveText(
    `Прибытие в ${arrival.slice(0, 5)}`,
  );
  return arrival;
}
