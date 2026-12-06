import type { CityStop } from "../city/city-data";
import {
  type ActionId,
  cargoCapacity,
  type getStopActions,
  type OrderId,
  orders,
  progress,
  type Shift,
  shiftEnd,
} from "./shift";

export function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing city element: ${selector}`);
  return found;
}

export function formatExactTime(minutes: number): string {
  const total = Math.floor(minutes * 60 + 1e-8);
  const parts = [
    Math.floor(total / 3600) % 24,
    Math.floor(total / 60) % 60,
    total % 60,
  ];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export const formatTime = (minutes: number) =>
  formatExactTime(minutes).slice(0, 5);

export function formatDuration(minutes: number): string {
  if (minutes > 0 && minutes < 1) return "меньше 1 мин";
  return `${Math.round(minutes)} мин`;
}

const totalBoxes = orders.reduce((total, order) => total + order.boxes, 0);
const leraArrivalNote = "По приезде напишите, пожалуйста.";

export function stopPreview(
  shift: Shift,
  stop: CityStop,
  eta: number,
  compact = false,
) {
  if (stop.id === "warehouse") return "";
  if (stop.id === "store") {
    if (!shift.store) return "Партия из магазина уже получена.";
    return shift.cargo
      ? "Для выдачи двух коробок нужен пустой кузов."
      : "В магазине готовы две коробки.";
  }
  const order = orders.find(({ id }) => id === stop.id);
  if (!order) return "";
  const remaining = order.boxes - shift.delivered[order.id];
  if (!remaining) return "Доставка выполнена.";
  const contact = order.id === "lera" ? leraArrivalNote : "";
  if (compact) {
    const window =
      order.opensAt !== undefined && eta < order.opensAt
        ? `Принимает с ${formatTime(order.opensAt)}`
        : "";
    return [window, shift.cargo === 0 ? "Кузов пуст" : "", contact]
      .filter(Boolean)
      .join(" · ");
  }
  const cargo = `Осталось доставить ${remaining} · В кузове ${shift.cargo}`;
  if (order.opensAt === undefined)
    return [cargo, contact].filter(Boolean).join(" · ");
  const opens = formatTime(order.opensAt);
  return `${cargo} · ${eta < order.opensAt ? `До ${opens} придётся подождать` : `Принимает с ${opens}`}`;
}

export function createShiftHud(handlers: {
  onSelect: (id: CityStop["id"]) => void;
  onOpenVisit: (id: OrderId) => void;
  onAction: (id: ActionId) => void;
  onFinish: () => void;
  onRestart: () => void;
}) {
  const cargoCount = element("#cargo-count");
  const cargoSlots = document.querySelectorAll("[data-cargo-slot]");
  const closeTime = element<HTMLTimeElement>("#shift-closes");
  const orderProgress = element("#order-progress");
  const boxProgress = element("#box-progress");
  const toggle = element<HTMLButtonElement>("#orders-toggle");
  const chooser = element<HTMLDialogElement>("#order-dialog");
  const list = element("#order-list");
  const supplies = element("#supply-list");
  const panel = element("#stop-panel");
  const title = element("#stop-title");
  const warehouseTitle = element<HTMLButtonElement>("#open-warehouse");
  const details = element("#stop-details");
  const commands = element("#stop-commands");
  const finish = element<HTMLButtonElement>("#finish-shift");
  const dialog = element<HTMLDialogElement>("#finish-dialog");
  const results = element("#shift-results");
  const resultTitle = element("#result-title");
  const resultSummary = element("#result-summary");
  const resultOrders = element("#result-orders");

  closeTime.textContent = formatTime(shiftEnd);
  closeTime.dateTime = formatTime(shiftEnd);

  function closeOrders() {
    if (chooser.open) chooser.close();
  }

  toggle.addEventListener("click", () => chooser.showModal());
  element("#change-stop").addEventListener("click", () => chooser.showModal());
  element("#close-orders").addEventListener("click", closeOrders);
  chooser.addEventListener("click", (event) => {
    if (event.target === chooser) closeOrders();
  });
  finish.addEventListener("click", () => dialog.showModal());
  element("#cancel-finish").addEventListener("click", () => dialog.close());
  element("#confirm-finish").addEventListener("click", () => {
    dialog.close();
    handlers.onFinish();
  });
  element("#restart-shift").addEventListener("click", handlers.onRestart);

  function addDestination(
    group: HTMLElement,
    id: CityStop["id"],
    label: string,
  ) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "destination-card";
    const name = document.createElement("strong");
    name.textContent = label;
    const description = document.createElement("small");
    card.append(name, description);
    group.append(card);
    card.addEventListener("click", () => {
      closeOrders();
      handlers.onSelect(id);
    });
    return { card, description };
  }

  const depot = addDestination(supplies, "warehouse", "Склад X5");
  const store = addDestination(supplies, "store", "Пятёрочка");
  const cards = orders.map((order) => ({
    order,
    ...addDestination(list, order.id, order.label),
  }));

  function render(shift: Shift, driving = false) {
    const counts = progress(shift);
    cargoCount.textContent = `${shift.cargo} из ${cargoCapacity}`;
    cargoSlots.forEach((slot, index) => {
      slot.classList.toggle("is-filled", index < shift.cargo);
    });
    orderProgress.textContent = `${counts.addresses}/${orders.length}`;
    boxProgress.textContent = `${counts.boxes}/${totalBoxes}`;
    depot.description.textContent = shift.warehouse
      ? `Коробок в запасе: ${shift.warehouse}`
      : "Запас исчерпан";
    store.description.textContent = !shift.store
      ? "Партия получена"
      : shift.cargo
        ? "Нужен пустой кузов"
        : "Две коробки готовы";
    depot.card.setAttribute(
      "aria-current",
      shift.at === "warehouse" ? "location" : "false",
    );
    store.card.setAttribute(
      "aria-current",
      shift.at === "store" ? "location" : "false",
    );
    for (const { order, card, description } of cards) {
      const count = shift.delivered[order.id];
      const status =
        count === order.boxes ? "Доставлено" : `${count} из ${order.boxes}`;
      const opens =
        order.opensAt === undefined ? "" : ` · с ${formatTime(order.opensAt)}`;
      const contact =
        order.id === "lera" && count < order.boxes
          ? ` · ${leraArrivalNote}`
          : "";
      description.textContent = `${order.address} · ${status}${opens}${contact}`;
      card.setAttribute(
        "aria-current",
        shift.at === order.id ? "location" : "false",
      );
    }

    const ended = Boolean(shift.endReason);
    if (driving || ended) closeOrders();
    finish.hidden = ended;
    finish.disabled = driving;
    if (!ended) {
      results.hidden = true;
      return;
    }

    resultTitle.textContent =
      shift.endReason === "complete"
        ? "Все заказы доставлены"
        : "Смена завершена";
    const summary = document.createElement("p");
    const reason = shift.endReason === "time" ? "Время вышло. " : "";
    summary.textContent = `${reason}Заказы ${counts.addresses}/${orders.length} · Коробки ${counts.boxes}/${totalBoxes}`;
    resultSummary.replaceChildren(summary);
    if (shift.bonus) {
      const bonus = document.createElement("p");
      bonus.textContent = "+1 · Оксана: обе коробки с первого визита с 17:00";
      resultSummary.append(bonus);
    }
    resultOrders.replaceChildren(
      ...orders.map((order) => {
        const row = document.createElement("li");
        const count = shift.delivered[order.id];
        const status =
          count === order.boxes
            ? "Доставлено"
            : count > 0
              ? "Частично доставлено"
              : shift.visited[order.id]
                ? "Побывали по адресу"
                : "Не посетили";
        row.textContent = `${order.label} · ${count} из ${order.boxes} · ${status}`;
        return row;
      }),
    );
    results.hidden = false;
    resultTitle.focus({ preventScroll: true });
  }

  function showStop(
    stop: CityStop | null,
    service?: ReturnType<typeof getStopActions>,
    focus = false,
  ) {
    panel.hidden = !stop || !service;
    if (!stop || !service) return;
    const atWarehouse = stop.id === "warehouse";
    title.textContent = stop.label;
    title.hidden = atWarehouse;
    warehouseTitle.hidden = !atWarehouse;
    panel.setAttribute(
      "aria-labelledby",
      atWarehouse ? "open-warehouse" : "stop-title",
    );
    const text = service.message;
    details.textContent = text ?? "";
    details.hidden = !text;
    commands.replaceChildren();
    const id = stop.id;
    if (id !== "warehouse" && id !== "store") {
      const row = document.createElement("div");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "primary-button";
      button.textContent = "Открыть встречу";
      button.addEventListener("click", () => handlers.onOpenVisit(id));
      row.append(button);
      commands.append(row);
    }
    for (const action of service.actions) {
      const row = document.createElement("div");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `${action.label} · ${formatDuration(action.minutes)}`;
      button.disabled = Boolean(action.disabledReason);
      button.classList.add("primary-button");
      button.addEventListener("click", () => handlers.onAction(action.id));
      row.append(button);
      if (action.disabledReason) {
        const note = document.createElement("small");
        note.textContent = action.disabledReason;
        row.append(note);
      }
      commands.append(row);
    }
    if (focus) {
      (atWarehouse ? warehouseTitle : title).focus({ preventScroll: true });
    }
  }

  return { render, showStop, closeOrders };
}
