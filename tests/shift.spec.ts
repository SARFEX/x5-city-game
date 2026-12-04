import { expect, type Page, test } from "@playwright/test";
import type { StopId } from "../src/game/shift";
import { chooseStop } from "./city-controls";

const handOff = /^Передать коробку ·/;

test.use({ reducedMotion: "reduce" });

async function travel(page: Page, destination: StopId) {
  await chooseStop(page, destination);
  const status = page.locator("#scene-status");
  const eta =
    (await page.locator("#depart-eta").getAttribute("datetime")) ?? "";
  expect(eta).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  await expect(status).toHaveText(`Прибытие в ${eta.slice(0, 5)}`);
  await page.getByRole("button", { name: "Поехать" }).click();
  await expect(page.locator("#city-time")).toHaveAttribute("datetime", eta);
  await expect(status).toHaveText(/^Прибыли ·/);
}

async function action(page: Page, name: RegExp) {
  await page.locator("#stop-commands").getByRole("button", { name }).click();
}

test("заказы, складская догрузка и частичный итог работают без лишнего расхода времени", async ({
  page,
}) => {
  await page.goto("/");
  const time = page.locator("#city-time");
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(page.locator(".cargo-slot.is-filled")).toHaveCount(2);
  await expect(page.locator(".city-progress")).toContainText("Заказы");
  await chooseStop(page, "warehouse");
  await expect(page.locator("#stop-details")).toContainText("На складе 2 из 2");
  await expect(page.getByRole("button", { name: /^Загрузить/ })).toBeDisabled();

  const toggle = page.getByRole("button", { name: "Куда едем?" });
  await toggle.press("Enter");
  const chooser = page.getByRole("dialog", { name: "Куда едем?" });
  await expect(chooser).toBeVisible();
  await expect(
    chooser.getByRole("button", { name: /Пятёрочка/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.press("Enter");
  const list = page.getByRole("region", { name: "Список заказов" });
  await expect(list.getByRole("button")).toHaveCount(5);
  await expect(
    list.getByRole("button", { name: /Павел Ильич.*Дом за МГУ/ }),
  ).toBeVisible();
  await list
    .getByRole("button", {
      name: /Оксана.*Пятиэтажка у булочной.*0 из 2.*17:00/,
    })
    .click();
  await expect(page.getByRole("heading", { name: "Оксана" })).toBeFocused();
  await expect(page.locator("#stop-preview")).toHaveText("Принимает с 17:00");
  await expect(page.getByRole("button", { name: "Поехать" })).toHaveText(
    "Поехать к 16:00",
  );
  const change = page.getByRole("button", {
    name: /Оксана Выбрать другой адрес/i,
  });
  await change.press("Enter");
  await expect(chooser).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toBeHidden();
  await expect(change).toBeFocused();
  await page.getByRole("button", { name: "Закрыть маршрут" }).press("Enter");
  await expect(time).toHaveText("15:40");
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();

  await travel(page, "pavel");
  await action(page, handOff);
  await expect(page.locator("#cargo-count")).toHaveText("1 из 2");
  await expect(page.locator(".cargo-slot.is-filled")).toHaveCount(1);
  await expect(page.locator("#order-progress")).toHaveText("1/5");
  await travel(page, "warehouse");
  await action(page, /^Загрузить коробку · 4 мин/);
  await expect(page.locator("#stop-details")).toContainText("На складе 1 из 2");
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(page.getByRole("button", { name: /^Загрузить/ })).toBeDisabled();

  const stockTime = await time.getAttribute("datetime");
  const finish = page.getByRole("button", { name: "Завершить смену" });
  const dialog = page.getByRole("dialog", { name: "Завершить смену?" });
  await expect(finish).toBeHidden();
  await page.locator("#shift-menu summary").click();
  await finish.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await time.getAttribute("datetime")).toBe(stockTime);
  await finish.click();
  await dialog.getByRole("button", { name: "Завершить", exact: true }).click();
  await expect(page.locator("#result-summary")).toContainText(
    "Заказы 1/5 · Коробки 1/6",
  );
  await expect(page.locator("#result-orders")).toContainText(
    "Павел Ильич · 1 из 1 · Доставлено",
  );
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
  await page.getByRole("button", { name: "Повторить смену" }).click();
  await expect(page.locator("#car-location")).toHaveText("Склад X5");
  await expect(time).toHaveText("15:40");
  await expect(page.locator("#box-progress")).toHaveText("0/6");
});

test("две передачи Оксане за разные визиты закрывают смену", async ({
  page,
}) => {
  await page.goto("/");
  await travel(page, "ruslan");
  await action(page, /^Объехать дом/);
  await expect(page.locator("#car-location")).toHaveText(
    "Руслан · у второго подъезда",
  );
  await travel(page, "pavel");
  await action(page, handOff);
  await travel(page, "warehouse");
  await action(page, /^Загрузить коробки/);
  await expect(page.getByText("На складе больше нет коробок.")).toHaveCSS(
    "font-size",
    "15px",
  );
  await travel(page, "tamara");
  await action(page, handOff);
  await travel(page, "oksana");
  await action(page, handOff);
  await expect(page.locator("#stop-details")).toHaveText(
    /нужен отдельный визит/,
  );
  await expect(page.locator("#cargo-count")).toHaveText("0 из 2");
  await expect(page.locator(".cargo-slot.is-filled")).toHaveCount(0);
  await expect(page.locator("#order-progress")).toHaveText("3/5");
  await expect(page.locator("#box-progress")).toHaveText("4/6");
  await page.getByRole("button", { name: "Куда едем?" }).click();
  await expect(
    page.getByRole("button", { name: /Оксана.*1 из 2/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Закрыть список" }).click();
  await travel(page, "store");
  await action(page, /^Получить две коробки/);
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(
    page.getByRole("button", { name: /^Получить две коробки/ }),
  ).toBeDisabled();
  await travel(page, "lera");
  await action(page, handOff);
  await travel(page, "oksana");
  await chooseStop(page, "store");
  await expect(page.locator("#scene-status")).toHaveText(
    /После закрытия смены/,
  );
  await expect(page.getByRole("button", { name: "Поехать" })).toBeDisabled();
  await expect(page.locator("#stop-preview")).toBeVisible();
  await chooseStop(page, "oksana");
  await action(page, handOff);
  await expect(
    page.getByRole("heading", { name: "Все заказы доставлены" }),
  ).toBeVisible();
  await expect(page.locator("#result-summary")).toHaveText(
    "Заказы 5/5 · Коробки 6/6",
  );
  await expect(page.locator("#city-time")).toHaveAttribute(
    "datetime",
    "18:29:12",
  );
});

test("объезд у Руслана даёт бонус после выдачи в магазине, обе коробки можно сразу передать Оксане", async ({
  page,
}) => {
  await page.goto("/");
  await travel(page, "tamara");
  await action(page, handOff);
  await travel(page, "ruslan");
  await expect(page.locator("#stop-details")).toContainText(
    "Пешком 23 мин · Объезд 22 мин",
  );
  await expect(page.locator("#stop-commands")).toContainText(
    "Машина будет у второго подъезда · Шанс на +1",
  );
  await action(page, /^Объехать дом/);
  await expect(page.locator("#car-location")).toHaveText(
    "Руслан · у второго подъезда",
  );
  await chooseStop(page, "store");
  await expect(page.locator("#trip-minutes")).toHaveText("13 мин");
  await travel(page, "store");
  await action(page, /^Получить две коробки/);
  await travel(page, "oksana");
  await expect(page.locator("#stop-details")).toHaveText(
    "Оксана принимает с 17:00.",
  );
  await action(page, /^Дождаться 17:00/);
  await expect(page.locator("#city-time")).toHaveAttribute(
    "datetime",
    "17:00:00",
  );
  await action(page, /^Передать две коробки/);
  await expect(page.locator("#box-progress")).toHaveText("4/6");
  await travel(page, "warehouse");
  await action(page, /^Загрузить коробки/);
  await travel(page, "lera");
  await action(page, handOff);
  await travel(page, "pavel");
  await action(page, handOff);
  await expect(page.locator("#result-summary")).toContainText(
    "Заказы 5/5 · Коробки 6/6",
  );
  await expect(page.locator("#result-summary")).toContainText(
    "+1 · Попутный забор",
  );
  await expect(page.locator("#city-time")).toHaveText("18:22");
});
