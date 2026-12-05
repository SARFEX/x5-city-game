import {
  cargoCapacity,
  type Shift,
  type WarehouseTransfer,
  warehouseCapacity,
  warehouseTransferOptions,
} from "./shift";
import { element } from "./shift-hud";

const slotSelector = "[data-warehouse-slot]";

interface Drag {
  pointer: number;
  direction: WarehouseTransfer;
  source: HTMLElement;
  destination: HTMLElement;
  startX: number;
  startY: number;
  ghost: HTMLElement | null;
  hovered: HTMLElement | null;
}

interface Drop {
  source: HTMLElement;
  target: HTMLElement;
}

function showSlots(
  slots: readonly HTMLElement[],
  count: number,
  drop: Drop | null,
) {
  const countBefore = slots.filter((slot) =>
    slot.classList.contains("is-filled"),
  ).length;
  if (count === countBefore) return;
  const fill = count > countBefore;
  const candidates = slots.filter(
    (slot) => slot.classList.contains("is-filled") !== fill,
  );
  const preferred = fill ? drop?.target : drop?.source;
  if (preferred && candidates.includes(preferred)) {
    candidates.splice(candidates.indexOf(preferred), 1);
    candidates.unshift(preferred);
  }
  for (const slot of candidates.slice(0, Math.abs(count - countBefore))) {
    slot.classList.toggle("is-filled", fill);
  }
}

function canOpen(shift: Shift) {
  return shift.at === "warehouse" && !shift.travelTo && !shift.endReason;
}

export function createWarehouseDialog(
  onTransfer: (direction: WarehouseTransfer) => void,
) {
  const dialog = element<HTMLDialogElement>("#warehouse-dialog");
  const opener = element<HTMLButtonElement>("#open-warehouse");
  const closeButton = element<HTMLButtonElement>("#close-warehouse");
  const stockCount = element("#warehouse-stock-count");
  const cargoCount = element("#warehouse-cargo-count");
  const cost = element("#warehouse-transfer-cost");
  const status = element("#warehouse-status");
  const zones = {
    warehouse: element('[data-warehouse-zone="warehouse"]'),
    cargo: element('[data-warehouse-zone="cargo"]'),
  };
  const stockSlots = [
    ...zones.warehouse.querySelectorAll<HTMLElement>(slotSelector),
  ];
  const cargoSlots = [
    ...zones.cargo.querySelectorAll<HTMLElement>(slotSelector),
  ];
  const load = element<HTMLButtonElement>("#warehouse-load");
  const unload = element<HTMLButtonElement>("#warehouse-unload");
  const controls = { load, unload };
  let current: Shift | null = null;
  let drag: Drag | null = null;
  let committedDrop: Drop | null = null;

  function close() {
    clearDrag();
    current = null;
    if (dialog.open) dialog.close();
  }

  function render(shift: Shift) {
    if (!current) return;
    if (!canOpen(shift)) {
      close();
      return;
    }
    const cargoChange = shift.cargo - current.cargo;
    current = shift;
    stockCount.textContent = `${shift.warehouse} из ${warehouseCapacity}`;
    cargoCount.textContent = `${shift.cargo} из ${cargoCapacity}`;
    showSlots(stockSlots, shift.warehouse, committedDrop);
    showSlots(cargoSlots, shift.cargo, committedDrop);

    const loadOption = warehouseTransferOptions(shift, "load");
    const unloadOption = warehouseTransferOptions(shift, "unload");
    cost.textContent = loadOption.minutes
      ? `Первый перенос · ${loadOption.minutes} мин`
      : "Время работы уже учтено";

    const focused = document.activeElement;
    load.disabled = Boolean(loadOption.disabledReason);
    unload.disabled = Boolean(unloadOption.disabledReason);
    zones.warehouse.classList.toggle("can-transfer", !load.disabled);
    zones.cargo.classList.toggle("can-transfer", !unload.disabled);
    load.title = loadOption.disabledReason ?? "";
    unload.title = unloadOption.disabledReason ?? "";
    if (focused === load && load.disabled) {
      (unload.disabled ? closeButton : unload).focus({ preventScroll: true });
    } else if (focused === unload && unload.disabled) {
      (load.disabled ? closeButton : load).focus({ preventScroll: true });
    }

    let message = "";
    if (loadOption.disabledReason && unloadOption.disabledReason) {
      if (
        shift.cargo === cargoCapacity &&
        shift.warehouse === warehouseCapacity
      ) {
        message = "Склад и багажник заполнены.";
      } else if (shift.cargo === 0 && shift.warehouse === 0) {
        message = "Склад и багажник пусты.";
      } else {
        message = [
          ...new Set([loadOption.disabledReason, unloadOption.disabledReason]),
        ].join(" ");
      }
    } else if (cargoChange > 0) {
      message =
        shift.cargo === cargoCapacity
          ? "Багажник заполнен."
          : "Коробка переложена в багажник.";
    } else if (cargoChange < 0) {
      message =
        shift.warehouse === warehouseCapacity
          ? "Склад заполнен."
          : "Коробка возвращена на склад.";
    }
    if (status.textContent !== message) status.textContent = message;
  }

  function open(shift: Shift) {
    if (dialog.open || !canOpen(shift)) return;
    current = shift;
    render(shift);
    dialog.showModal();
  }

  function clearDrag() {
    if (!drag) return;
    const { pointer, source, destination, ghost, hovered } = drag;
    drag = null;
    source.classList.remove("is-drag-source");
    destination.classList.remove("is-drop-target");
    hovered?.classList.remove("is-drop-hover");
    ghost?.remove();
    if (source.hasPointerCapture(pointer))
      source.releasePointerCapture(pointer);
  }

  function perform(direction: WarehouseTransfer, drop: Drop | null = null) {
    if (!current || !dialog.open || controls[direction].disabled) return;
    clearDrag();
    committedDrop = drop;
    try {
      onTransfer(direction);
    } finally {
      committedDrop = null;
    }
  }

  function dropAt(active: Drag, event: PointerEvent) {
    const slot = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>(slotSelector);
    return slot &&
      active.destination.contains(slot) &&
      !slot.classList.contains("is-filled")
      ? slot
      : null;
  }

  dialog.addEventListener("pointerdown", (event) => {
    if (!current || drag || event.button !== 0 || !event.isPrimary) return;
    if (!(event.target instanceof Element)) return;
    const slot = event.target.closest<HTMLElement>(slotSelector);
    if (!slot?.classList.contains("is-filled")) return;
    const fromWarehouse = zones.warehouse.contains(slot);
    const direction = fromWarehouse ? "load" : "unload";
    if (controls[direction].disabled) return;
    drag = {
      pointer: event.pointerId,
      direction,
      source: slot,
      destination: fromWarehouse ? zones.cargo : zones.warehouse,
      startX: event.clientX,
      startY: event.clientY,
      ghost: null,
      hovered: null,
    };
    slot.setPointerCapture(event.pointerId);
  });

  dialog.addEventListener("pointermove", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    if (!drag.ghost) {
      if (
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6
      )
        return;
      const ghost = document.createElement("span");
      ghost.className = "warehouse-drag-ghost";
      ghost.setAttribute("aria-hidden", "true");
      dialog.append(ghost);
      drag.ghost = ghost;
      drag.source.classList.add("is-drag-source");
      drag.destination.classList.add("is-drop-target");
    }
    drag.ghost.style.left = `${event.clientX}px`;
    drag.ghost.style.top = `${event.clientY}px`;
    const hovered = dropAt(drag, event);
    if (hovered !== drag.hovered) {
      drag.hovered?.classList.remove("is-drop-hover");
      hovered?.classList.add("is-drop-hover");
      drag.hovered = hovered;
    }
  });

  dialog.addEventListener("pointerup", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const { direction, source, ghost } = drag;
    const target = ghost ? dropAt(drag, event) : null;
    clearDrag();
    if (target) perform(direction, { source, target });
  });

  for (const event of ["pointercancel", "lostpointercapture"] as const) {
    dialog.addEventListener(event, (pointerEvent) => {
      if (pointerEvent.pointerId === drag?.pointer) clearDrag();
    });
  }

  load.addEventListener("click", () => perform("load"));
  unload.addEventListener("click", () => perform("unload"));
  closeButton.addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    ) {
      close();
    }
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    current = null;
    clearDrag();
    const focused = document.activeElement;
    if (
      (focused === document.body || dialog.contains(focused)) &&
      !opener.hidden
    ) {
      opener.focus({ preventScroll: true });
    }
  });

  return { open, render };
}
