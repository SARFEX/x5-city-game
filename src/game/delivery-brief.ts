import { questAvatarUrl } from "./quest-art";
import type { OrderId } from "./shift";
import { element, formatTime } from "./shift-hud";
import "./delivery-brief.css";

export interface DeliveryBriefView {
  id: OrderId;
  name: string;
  address: string;
  note: string;
  remaining: number;
  opensAt?: number;
  complete: boolean;
  duration: string | null;
  arrival: string | null;
  approach: boolean;
  action: string;
  enabled: boolean;
  message?: string;
}

export function createDeliveryBrief(onConfirm: () => void) {
  const dialog = element<HTMLDialogElement>("#delivery-brief");
  const title = element("#delivery-brief-title");
  const avatar = element<HTMLImageElement>("#delivery-brief-avatar");
  const recipient = element("#delivery-brief-recipient");
  const address = element("#delivery-brief-address");
  const completed = element("#delivery-brief-completed");
  const order = element("#delivery-brief-order");
  const cargo = element("#delivery-brief-cargo");
  const hours = element("#delivery-brief-hours");
  const noteSection = element("#delivery-brief-note");
  const note = element("#delivery-brief-note-copy");
  const trip = element("#delivery-brief-trip");
  const duration = element("#delivery-brief-duration");
  const arrivalLabel = element("#delivery-brief-arrival-label");
  const arrival = element<HTMLTimeElement>("#delivery-brief-arrival");
  const message = element("#delivery-brief-message");
  const confirm = element<HTMLButtonElement>("#delivery-brief-confirm");
  const confirmLabel = element("#delivery-brief-confirm > span");
  let opener: HTMLElement | null = null;

  function close() {
    if (!dialog.open) return;
    dialog.close();
    opener?.setAttribute("aria-expanded", "false");
    opener?.focus({ preventScroll: true });
    opener = null;
  }

  function open(view: DeliveryBriefView, returnFocus: HTMLElement) {
    if (dialog.open) return;

    const url = questAvatarUrl(view.id);
    avatar.hidden = !url;
    if (url) avatar.src = url;
    else avatar.removeAttribute("src");
    recipient.textContent = view.name;
    address.textContent = view.address;
    completed.hidden = !view.complete;
    order.hidden = view.complete;
    cargo.textContent = `${view.remaining} ${view.remaining === 1 ? "коробка" : "коробки"}`;
    hours.textContent =
      view.opensAt === undefined
        ? "Всю смену"
        : `С ${formatTime(view.opensAt)}`;
    noteSection.hidden = !view.note;
    note.textContent = `«${view.note}»`;
    trip.hidden = !view.duration || !view.arrival;
    duration.textContent = view.duration;
    arrivalLabel.textContent = view.approach ? "У въезда" : "Прибытие";
    arrival.textContent = view.arrival?.slice(0, 5) ?? "";
    if (view.arrival) arrival.dateTime = view.arrival;
    else arrival.removeAttribute("datetime");
    message.hidden = !view.message;
    message.textContent = view.message ?? "";
    message.classList.toggle("delivery-brief__blocked", !view.enabled);
    confirmLabel.textContent = view.action;
    confirm.disabled = !view.enabled;
    if (view.message) confirm.setAttribute("aria-describedby", message.id);
    else confirm.removeAttribute("aria-describedby");

    opener = returnFocus;
    opener.setAttribute("aria-expanded", "true");
    dialog.showModal();
    dialog.scrollTop = 0;
    title.focus({ preventScroll: true });
  }

  element("#delivery-brief-back").addEventListener("click", close);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  confirm.addEventListener("click", () => {
    if (dialog.open && !confirm.disabled) onConfirm();
  });

  return { open, close };
}
