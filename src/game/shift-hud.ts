import type { CityStop } from "../city/city-data";
import {
  type ActionId,
  cargoCapacity,
  durationInSeconds,
  type getStopActions,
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

export function formatTime(minutes: number): string {
  const total = Math.floor(minutes * 60 + 1e-8);
  const parts = [
    Math.floor(total / 3600) % 24,
    Math.floor(total / 60) % 60,
    total % 60,
  ];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export function formatDuration(minutes: number): string {
  const seconds = durationInSeconds(minutes);
  if (minutes === 0) return "0 мин";
  if (seconds === 0) return "меньше 1 с";
  if (seconds < 60) return `${seconds} с`;
  const wholeMinutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder
    ? `${wholeMinutes} мин ${remainder} с`
    : `${wholeMinutes} мин`;
}

const shortTime = (minutes: number) => formatTime(minutes).slice(0, 5);
const totalBoxes = orders.reduce((total, order) => total + order.boxes, 0);

export function stopPreview(shift: Shift, stop: CityStop, eta: number) {
  if (stop.id === "warehouse") {
    return `На складе ${shift.warehouse} из 2 · Свободно мест ${cargoCapacity - shift.cargo}`;
  }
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
  const cargo = `Осталось доставить ${remaining} · В кузове ${shift.cargo}`;
  if (order.opensAt === undefined) return cargo;
  const opens = shortTime(order.opensAt);
  return `${cargo} · ${eta < order.opensAt ? `До ${opens} придётся подождать` : `Принимает с ${opens}`}`;
}

export function createShiftHud(handlers: {
  onSelect: (id: CityStop["id"]) => void;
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
  const list = element("#order-list");
  const panel = element("#stop-panel");
  const title = element("#stop-title");
  const details = element("#stop-details");
  const commands = element("#stop-commands");
  const finish = element<HTMLButtonElement>("#finish-shift");
  const dialog = element<HTMLDialogElement>("#finish-dialog");
  const results = element("#shift-results");
  const resultTitle = element("#result-title");
  const resultSummary = element("#result-summary");
  const resultOrders = element("#result-orders");

  closeTime.textContent = shortTime(shiftEnd);
  closeTime.dateTime = shortTime(shiftEnd);

  function showOrders(visible: boolean) {
    list.hidden = !visible;
    toggle.setAttribute("aria-expanded", String(visible));
  }

  toggle.addEventListener("click", () => showOrders(list.hidden === true));
  list.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    showOrders(false);
    toggle.focus();
  });
  finish.addEventListener("click", () => dialog.showModal());
  element("#cancel-finish").addEventListener("click", () => dialog.close());
  element("#confirm-finish").addEventListener("click", () => {
    dialog.close();
    handlers.onFinish();
  });
  element("#restart-shift").addEventListener("click", handlers.onRestart);

  const cards = orders.map((order) => {
    const card = document.createElement("button");
    card.type = "button";
    const name = document.createElement("strong");
    name.textContent = order.label;
    const description = document.createElement("small");
    card.append(name, description);
    list.append(card);
    card.addEventListener("click", () => {
      showOrders(false);
      handlers.onSelect(order.id);
    });
    return { order, description };
  });

  function render(shift: Shift, driving = false) {
    const counts = progress(shift);
    cargoCount.textContent = `${shift.cargo} из ${cargoCapacity}`;
    cargoSlots.forEach((slot, index) => {
      slot.classList.toggle("is-filled", index < shift.cargo);
    });
    orderProgress.textContent = `${counts.addresses}/${orders.length}`;
    boxProgress.textContent = `${counts.boxes}/${totalBoxes}`;
    for (const { order, description } of cards) {
      const count = shift.delivered[order.id];
      const status =
        count === order.boxes ? "Доставлено" : `${count} из ${order.boxes}`;
      const opens =
        order.opensAt === undefined ? "" : ` · с ${shortTime(order.opensAt)}`;
      description.textContent = `${order.landmark} · ${status}${opens}`;
    }

    const ended = Boolean(shift.endReason);
    toggle.disabled = driving || ended;
    if (toggle.disabled) showOrders(false);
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
    summary.textContent = `${reason}Адреса ${counts.addresses}/${orders.length} · Коробки ${counts.boxes}/${totalBoxes}`;
    resultSummary.replaceChildren(summary);
    if (shift.bonus) {
      const bonus = document.createElement("p");
      bonus.textContent = "+1 · Попутный забор";
      resultSummary.append(bonus);
    }
    resultOrders.replaceChildren(
      ...orders.map((order) => {
        const row = document.createElement("li");
        const count = shift.delivered[order.id];
        const status =
          count === order.boxes
            ? "Доставлено"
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
    title.textContent = stop.label;
    const bonus = service.bonusPreview;
    const text = bonus
      ? `До выдачи в «Пятёрочке» · Пешком ${formatDuration(bonus.walk)} · Объезд ${formatDuration(bonus.drive)}. Заберите коробки следующим рейсом для +1.`
      : service.message;
    details.textContent = text ?? "";
    details.hidden = !text;
    commands.replaceChildren();
    for (const action of service.actions) {
      const row = document.createElement("div");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `${action.label} · ${formatDuration(action.minutes)}`;
      button.disabled = Boolean(action.disabledReason);
      button.addEventListener("click", () => handlers.onAction(action.id));
      row.append(button);
      if (action.disabledReason) {
        const note = document.createElement("small");
        note.textContent = action.disabledReason;
        row.append(note);
      } else if (action.id === "walk" || action.id === "drive") {
        const note = document.createElement("small");
        const parking =
          action.id === "walk"
            ? "Машина останется у арки"
            : "Машина будет у второго подъезда";
        note.textContent =
          action.id === bonus?.faster ? `${parking} · Шанс на +1` : parking;
        row.append(note);
      }
      commands.append(row);
    }
    if (focus) title.focus({ preventScroll: true });
  }

  return { render, showStop, showOrders };
}
