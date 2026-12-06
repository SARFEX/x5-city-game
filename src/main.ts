import Phaser from "phaser";
import {
  type CityStop,
  roadData,
  ruslanAlternateParking,
  stops,
  warehouse,
  wideTurnZones,
  world,
} from "./city/city-data";
import { applyArterialLanes } from "./city/driving-lanes";
import { type DrivingRoute, roundIntersections } from "./city/intersections";
import { createRoadGraph, type GraphRoute } from "./city/navigation";
import { endAtRouteMinute, startAtRoadPosition } from "./city/route-resume";
import { createTrafficRoutes } from "./city/traffic-routes";
import { CityScene, type DriveStop } from "./game/city-scene";
import { createGameConfig } from "./game/config";
import { createDeliveryBrief } from "./game/delivery-brief";
import { questAvatarUrl } from "./game/quest-art";
import { openQuestDialog, openQuestPreview } from "./game/quest-preview";
import {
  type QuestState,
  questTriggerProgress,
  reopenQuest,
  startQuest,
} from "./game/quests";
import {
  type ActionId,
  applyQuestProgress,
  applyStopAction,
  arrive as arriveAtStop,
  canTravel,
  createShift,
  finishShift,
  getStopActions,
  leaveStop,
  type OrderId,
  orders,
  stopOnRoad as recordRoadStop,
  transferWarehouseBox,
} from "./game/shift";
import {
  createShiftHud,
  element,
  formatDuration,
  formatExactTime,
  formatTime,
  stopPreview,
} from "./game/shift-hud";
import { createWarehouseDialog } from "./game/warehouse-dialog";
import "./style.css";

interface Trip {
  destination: CityStop;
  route: DrivingRoute;
  graphRoute: GraphRoute;
  graphOffset: number;
  approach: boolean;
  start: number;
  arrival: number;
}

interface StopPreview {
  trip: Trip | null;
  order: (typeof orders)[number] | undefined;
  message: string;
}

const graph = createRoadGraph(roadData);
const parent = element("#game");
const header = element(".city-header");
const findCar = element<HTMLButtonElement>("#find-car");
const menu = element<HTMLDetailsElement>("#shift-menu");
const menuToggle = element<HTMLElement>("#shift-menu summary");
const finishDialog = element<HTMLDialogElement>("#finish-dialog");
const tripPanel = element(".trip-panel");
const tripTitle = element("#trip-title");
const routeRow = element(".route-row");
const routeTitle = element("#route-title");
const routeLabel = element("#route-label");
const routeAvatar = element<HTMLImageElement>("#route-avatar");
const routeCompleted = element("#route-completed");
const changeStop = element<HTMLButtonElement>("#change-stop");
const ordersButton = element<HTMLButtonElement>("#orders-toggle");
const status = element<HTMLOutputElement>("#scene-status");
const clock = element<HTMLTimeElement>("#city-time");
const carLocation = element("#car-location");
const previewDetails = element("#stop-preview");
const duration = element("#trip-duration");
const tripMinutes = element("#trip-minutes");
const depart = element<HTMLButtonElement>("#depart");
const departEta = element<HTMLTimeElement>("#depart-eta");
const viewDelivery = element<HTMLButtonElement>("#view-delivery");
const closeRoute = element<HTMLButtonElement>("#close-route");
const stopDrive = element<HTMLButtonElement>("#stop-drive");
const driveProgressPanel = element(".drive-progress");
const driveProgress = element<HTMLProgressElement>("#drive-progress");
const drivePercent = element("#drive-percent");
const retry = element<HTMLButtonElement>("#retry");
const roads = element<HTMLInputElement>("#show-roads");
const roadToggle = element(".road-toggle");
const warehouseTitle = element<HTMLButtonElement>("#open-warehouse");

let parking = warehouse.parking;
let roadside: {
  position: DriveStop["position"];
  resume?: { trip: Trip; remaining: DrivingRoute; graphOffset: number };
} | null = null;
let shift = createShift();
let preview: StopPreview | null = null;
let inProgress: Trip | null = null;
let visit: QuestState | null = null;

const warehouseDialog = createWarehouseDialog((direction) => {
  const next = transferWarehouseBox(shift, direction);
  if (next === shift) return;
  shift = next;
  renderShift();
});

const deliveryBrief = createDeliveryBrief(() => {
  if (!preview?.order) return;
  const { order } = preview;
  deliveryBrief.close();
  if (shift.at === order.id) {
    closePreview();
    if (shift.delivered[order.id] < order.boxes) openVisit(order.id, false);
  } else {
    departOnPreview();
  }
});

function openWarehouse() {
  if (shift.at !== "warehouse" || shift.endReason) return;
  menu.open = false;
  warehouseTitle.focus({ preventScroll: true });
  warehouseDialog.open(shift);
}

const cityStops = new Map<string, CityStop>(
  stops.map((stop) => [stop.id, stop]),
);
function planTrip(destination: CityStop): Trip | null {
  const resume = roadside?.resume;
  if (resume?.trip.destination.id === destination.id) {
    return {
      ...resume.trip,
      route: resume.remaining,
      graphOffset: resume.graphOffset,
      start: shift.minute,
    };
  }

  const graphRoute = graph.findRoute(parking, destination.parking);
  if (!graphRoute) return null;
  let route = roundIntersections(
    applyArterialLanes(graphRoute, world.height),
    world.height,
    wideTurnZones,
  );
  if (roadside) {
    route = startAtRoadPosition(
      route,
      roadside.position,
      graph.pointAt(parking),
    );
  }
  const trigger =
    destination.id === "ruslan"
      ? questTriggerProgress(destination.id, shift.delivered.ruslan)
      : 1;
  if (trigger < 1)
    route = endAtRouteMinute(route, graphRoute.minutes * trigger);
  return {
    destination,
    route,
    graphRoute,
    graphOffset: 0,
    approach: trigger < 1,
    start: shift.minute,
    arrival: shift.minute + route.minutes,
  };
}

function showTripPanel(
  mode: "idle" | "preview" | "driving" | "stop",
  label = "",
) {
  tripPanel.dataset.mode = mode;
  tripTitle.textContent = label;
  tripTitle.hidden = !label || mode === "stop" || mode === "preview";
  routeRow.hidden = mode !== "preview";
  ordersButton.hidden = mode === "preview" || mode === "driving";
  stopDrive.hidden = mode !== "driving";
  driveProgressPanel.hidden = mode !== "driving";
  if (mode !== "preview") {
    duration.hidden = true;
    previewDetails.hidden = true;
  }
  if (mode !== "stop") hud.showStop(null);
}

function showCurrentStop(stop: CityStop, focus = false) {
  showTripPanel("stop");
  const service = getStopActions(shift);
  hud.showStop(
    stop,
    {
      ...service,
      message: service.message ?? stopPreview(shift, stop, shift.minute),
    },
    focus,
  );
}

function openVisit(id: OrderId, firstVisit: boolean) {
  const stop = cityStops.get(id);
  if (!stop || shift.at !== id || shift.endReason) return;

  visit =
    visit?.id === id
      ? reopenQuest(visit)
      : startQuest({
          id,
          minute: shift.minute,
          cargo: shift.cargo as QuestState["cargo"],
          delivered: shift.delivered[id],
          firstVisit,
          lastDelivery: orders.every(
            (order) =>
              order.id === id || shift.delivered[order.id] === order.boxes,
          ),
        });

  openQuestDialog(visit, {
    returnFocus: ordersButton,
    deliveries: shift.delivered,
    onProgress: (next) => {
      visit = next;
      shift = applyQuestProgress(shift, next);
      if (!next.exit) renderShift();
    },
    onExit: (next) => {
      if (id === "ruslan" && roadside && next.parking === "home") {
        parking = stop.parking;
        roadside = null;
        scene.placeCar(graph.pointAt(parking));
      }
      status.value = `Машина здесь · ${stop.label}`;
      renderShift();
      if (next.exit === "map") showCurrentStop(stop);
    },
  });
}

function selectStop(stop: CityStop, focus = false) {
  if (inProgress || shift.endReason) return;
  menu.open = false;
  hud.closeOrders();
  const order = orders.find(({ id }) => id === stop.id);
  const atStop = shift.at === stop.id;
  if (atStop && !order) {
    preview = null;
    scene.showRoute(null);
    status.value = `Машина здесь · ${stop.label}`;
    showCurrentStop(stop, focus);
    if (stop.id === "warehouse") openWarehouse();
    return;
  }

  showTripPanel("preview", stop.label);
  routeLabel.textContent = stop.label;
  const planned = atStop ? null : planTrip(stop);
  const trip = planned?.route.segments.length ? planned : null;
  const canDepart = Boolean(trip && canTravel(shift, trip.route.minutes));
  const message = atStop
    ? "Вы здесь"
    : !trip
      ? "До этой остановки нет проезда."
      : canDepart
        ? ""
        : "Прибытие после закрытия смены";
  preview = { trip, order, message };
  const exactEta = trip ? formatExactTime(trip.arrival) : "";
  const eta = exactEta.slice(0, 5);
  scene.showRoute(trip?.route ?? null);
  const avatar = order && questAvatarUrl(order.id);
  routeAvatar.hidden = !avatar;
  if (avatar) routeAvatar.src = avatar;
  const complete = Boolean(order && shift.delivered[order.id] === order.boxes);
  routeCompleted.hidden = !complete;
  changeStop.setAttribute(
    "aria-describedby",
    complete
      ? "route-completed trip-duration stop-preview"
      : "trip-duration stop-preview",
  );
  viewDelivery.hidden = !order;
  depart.hidden = Boolean(order);
  depart.disabled = !canDepart;
  departEta.dateTime = exactEta;
  departEta.textContent = eta ? ` к ${eta}` : "";
  duration.hidden = !trip;
  tripMinutes.textContent = trip ? formatDuration(trip.route.minutes) : "";
  previewDetails.textContent =
    message ||
    (trip && !complete ? stopPreview(shift, stop, trip.arrival, true) : "");
  previewDetails.hidden = !previewDetails.textContent;
  status.value = eta
    ? canDepart
      ? `Прибытие в ${eta}`
      : `Прибытие в ${eta} · После закрытия смены`
    : message;
  if (focus) routeTitle.focus({ preventScroll: true });
}

function closePreview() {
  if (tripPanel.dataset.mode !== "preview") return;
  preview = null;
  scene.showRoute(null);
  const stop = shift.at && cityStops.get(shift.at);
  if (stop) {
    status.value = `Машина здесь · ${stop.label}`;
    showCurrentStop(stop, true);
    return;
  }
  showTripPanel("idle", carLocation.textContent ?? "");
  status.value = "";
  ordersButton.focus({ preventScroll: true });
}

function updateClock(value: number) {
  const time = formatExactTime(value);
  if (clock.dateTime === time) return;
  clock.dateTime = time;
  const visible = time.slice(0, 5);
  if (clock.textContent !== visible) clock.textContent = visible;
}

function renderShift() {
  updateClock(shift.minute);
  scene.setStopProgress(shift.delivered);
  warehouseDialog.render(shift);
  hud.render(shift, Boolean(inProgress));
  tripPanel.hidden = Boolean(shift.endReason);
  findCar.hidden = Boolean(shift.endReason);
  if (!shift.endReason) return;
  menu.open = false;
  preview = null;
  deliveryBrief.close();
  hud.showStop(null);
  scene.showRoute(null);
}

function finishTrip() {
  inProgress = null;
  scene.showRoute(null);
  renderShift();
}

function arrive(trip: Trip) {
  if (inProgress !== trip) return;
  const stop = trip.destination;
  parking = stop.parking;
  roadside = null;
  if (trip.approach) {
    parking = graph.parkingAt(
      trip.graphRoute,
      trip.graphOffset + trip.route.minutes,
    );
    const position =
      trip.route.segments.at(-1)?.points.at(-1) ?? graph.pointAt(parking);
    roadside = { position };
  }
  const resident =
    stop.id !== "warehouse" && stop.id !== "store" ? stop.id : null;
  const firstVisit = resident !== null && !shift.visited[resident];
  shift = arriveAtStop(shift, stop.id, trip.arrival);
  carLocation.textContent = stop.label;
  status.value = `${trip.approach ? "Подъезжаем" : "Прибыли"} · ${stop.label}`;
  finishTrip();
  if (!shift.endReason) {
    if (resident) {
      showCurrentStop(stop);
      openVisit(resident, firstVisit);
    } else {
      showCurrentStop(stop, true);
      if (stop.id === "warehouse") openWarehouse();
    }
  }
}

function stopOnRoad(trip: Trip, stop: DriveStop) {
  if (inProgress !== trip) return;
  shift = recordRoadStop(shift, trip.start + stop.spentMinutes);
  const graphOffset = Math.min(
    trip.graphRoute.minutes,
    trip.graphOffset + stop.spentMinutes,
  );
  parking = graph.parkingAt(trip.graphRoute, graphOffset);
  roadside = {
    position: stop.position,
    resume: { trip, remaining: stop.remaining, graphOffset },
  };
  carLocation.textContent = "На дороге";
  status.value = `Остановились · В пути ${formatDuration(stop.spentMinutes)}`;
  finishTrip();
  if (!shift.endReason) {
    showTripPanel("idle", "На дороге");
    ordersButton.focus({ preventScroll: true });
  }
}

function takeStopAction(action: ActionId) {
  const next = applyStopAction(shift, action);
  if (next === shift) return;
  shift = next;
  renderShift();
  const stop = shift.at && cityStops.get(shift.at);
  if (stop && !shift.endReason) showCurrentStop(stop, true);
}

const hud = createShiftHud({
  onSelect: (id) => {
    const stop = cityStops.get(id);
    if (stop) selectStop(stop, true);
  },
  onOpenVisit: (id) => openVisit(id, false),
  onAction: takeStopAction,
  onFinish: () => {
    shift = finishShift(shift);
    renderShift();
  },
  onRestart: () => {
    shift = createShift();
    parking = warehouse.parking;
    roadside = null;
    visit = null;
    scene.placeCar(graph.pointAt(parking));
    scene.restartTraffic();
    carLocation.textContent = warehouse.label;
    status.value = "";
    showCurrentStop(warehouse);
    renderShift();
    ordersButton.focus({ preventScroll: true });
  },
});

const scene = new CityScene({
  roads: graph.roads,
  trafficRoutes: createTrafficRoutes(graph, world.height, wideTurnZones, [
    ...stops.map(({ parking }) => parking),
    ruslanAlternateParking,
  ]),
  start: graph.pointAt(warehouse.parking),
  onSelect: selectStop,
  onReady: () => {
    carLocation.textContent = warehouse.label;
    status.value = "";
    header.hidden = false;
    showCurrentStop(warehouse);
    renderShift();
    scene.setRoadsVisible(roads.checked);
    const questPreview = new URLSearchParams(location.search).get(
      "quest-preview",
    );
    if (import.meta.env.DEV && questPreview) {
      openQuestPreview(questPreview, ordersButton);
    }
  },
  onLoadError: () => {
    status.value = "Не удалось загрузить карту. Попробуйте ещё раз.";
    retry.hidden = false;
  },
});

roads.checked = new URLSearchParams(location.search).has("roads");
roadToggle.hidden = !import.meta.env.DEV && !roads.checked;
roads.addEventListener("change", () => scene.setRoadsVisible(roads.checked));
element("#zoom-in").addEventListener("click", () => scene.zoomBy(1.25));
element("#zoom-out").addEventListener("click", () => scene.zoomBy(0.8));
findCar.addEventListener("click", () => scene.focusCar());
retry.addEventListener("click", () => location.reload());
warehouseTitle.addEventListener("click", openWarehouse);

document.addEventListener("pointerdown", (event) => {
  if (
    event.target instanceof Node &&
    menu.open &&
    !menu.contains(event.target) &&
    !finishDialog.open
  ) {
    menu.open = false;
  }
});
for (const trigger of [ordersButton, changeStop]) {
  trigger.addEventListener("click", () => {
    menu.open = false;
  });
}
menu.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.open) {
    menu.open = false;
    menuToggle.focus();
  }
});
closeRoute.addEventListener("click", closePreview);
tripPanel.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closePreview();
});

viewDelivery.addEventListener("click", () => {
  if (!preview?.order || inProgress || shift.endReason) return;
  const { order, trip, message } = preview;
  const atStop = shift.at === order.id;
  const remaining = order.boxes - shift.delivered[order.id];
  deliveryBrief.open(
    {
      id: order.id,
      name: order.label,
      address: order.address,
      note: order.note,
      remaining,
      opensAt: order.opensAt,
      complete: remaining === 0,
      duration: trip ? formatDuration(trip.route.minutes) : null,
      arrival: trip ? formatExactTime(trip.arrival) : null,
      approach: trip?.approach ?? false,
      action: atStop ? (remaining ? "Открыть встречу" : "На карту") : "Поехать",
      enabled: atStop || Boolean(trip && canTravel(shift, trip.route.minutes)),
      message: message || (remaining && shift.cargo === 0 ? "Кузов пуст" : ""),
    },
    viewDelivery,
  );
});

function departOnPreview() {
  const trip = preview?.trip;
  if (!trip || inProgress) return;
  const next = leaveStop(shift, trip.destination.id, trip.route.minutes);
  if (next === shift) return;
  shift = next;
  visit = null;
  preview = null;
  inProgress = trip;
  showTripPanel("driving", trip.destination.label);
  renderShift();
  stopDrive.disabled = false;
  carLocation.textContent = "В пути";
  status.value = `Прибытие в ${formatTime(trip.arrival)}`;
  const totalMinutes = trip.graphRoute.minutes;
  scene.drive(trip.route, {
    onTime: (spentMinutes) => {
      if (inProgress !== trip) return;
      updateClock(trip.start + spentMinutes);
      const ratio =
        totalMinutes > 0
          ? Math.min(1, (trip.graphOffset + spentMinutes) / totalMinutes)
          : 1;
      driveProgress.value = ratio;
      const percent = `${Math.floor(ratio * 100)}%`;
      if (drivePercent.textContent !== percent)
        drivePercent.textContent = percent;
    },
    onArrival: () => arrive(trip),
    onStop: (stop) => stopOnRoad(trip, stop),
  });
  if (inProgress === trip) {
    stopDrive.focus({ preventScroll: true });
  }
}
depart.addEventListener("click", departOnPreview);

stopDrive.addEventListener("click", () => {
  if (!scene.stopDrive()) return;
  stopDrive.disabled = true;
  status.value = "Тормозим…";
});

new Phaser.Game(createGameConfig(parent, scene));
