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
import { startAtRoadPosition } from "./city/route-resume";
import { createTrafficRoutes } from "./city/traffic-routes";
import { CityScene, type DriveStop } from "./game/city-scene";
import { createGameConfig } from "./game/config";
import {
  type ActionId,
  applyStopAction,
  arrive as arriveAtStop,
  canTravel,
  createShift,
  finishShift,
  getStopActions,
  leaveStop,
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
  start: number;
  arrival: number;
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
let roadside: { trip: Trip; stop: DriveStop; graphOffset: number } | null =
  null;
let shift = createShift();
let preview: Trip | null = null;
let inProgress: Trip | null = null;

const warehouseDialog = createWarehouseDialog((direction) => {
  const next = transferWarehouseBox(shift, direction);
  if (next === shift) return;
  shift = next;
  renderShift();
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
const ruslan = cityStops.get("ruslan");
const store = cityStops.get("store");
const ruslanStoreTimes =
  ruslan && store
    ? {
        walk:
          graph.findRoute(ruslan.parking, store.parking)?.minutes ?? Infinity,
        drive:
          graph.findRoute(ruslanAlternateParking, store.parking)?.minutes ??
          Infinity,
      }
    : undefined;

function planTrip(destination: CityStop): Trip | null {
  if (roadside?.trip.destination.id === destination.id) {
    return {
      ...roadside.trip,
      route: roadside.stop.remaining,
      graphOffset: roadside.graphOffset,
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
      roadside.stop.position,
      graph.pointAt(parking),
    );
  }
  return {
    destination,
    route,
    graphRoute,
    graphOffset: 0,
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
  const service = getStopActions(shift, ruslanStoreTimes);
  hud.showStop(
    stop,
    {
      ...service,
      message: service.message ?? stopPreview(shift, stop, shift.minute),
    },
    focus,
  );
}

function selectStop(stop: CityStop, focus = false) {
  if (inProgress || shift.endReason) return;
  menu.open = false;
  hud.closeOrders();
  if (shift.at === stop.id) {
    preview = null;
    scene.showRoute(null);
    status.value = `Машина здесь · ${stop.label}`;
    showCurrentStop(stop, focus);
    if (stop.id === "warehouse") openWarehouse();
    return;
  }

  showTripPanel("preview", stop.label);
  routeLabel.textContent = stop.label;
  const planned = planTrip(stop);
  preview = planned?.route.segments.length ? planned : null;
  const canDepart = Boolean(preview && canTravel(shift, preview.route.minutes));
  const exactEta = preview ? formatExactTime(preview.arrival) : "";
  const eta = exactEta.slice(0, 5);
  scene.showRoute(preview?.route ?? null);
  depart.disabled = !canDepart;
  departEta.dateTime = exactEta;
  departEta.textContent = eta ? ` к ${eta}` : "";
  duration.hidden = !preview;
  if (preview) tripMinutes.textContent = formatDuration(preview.route.minutes);
  previewDetails.textContent = preview
    ? canDepart
      ? stopPreview(shift, stop, preview.arrival, true)
      : "Прибытие после закрытия смены"
    : "До этой остановки нет проезда.";
  previewDetails.hidden = !previewDetails.textContent;
  status.value = eta
    ? canDepart
      ? `Прибытие в ${eta}`
      : `Прибытие в ${eta} · После закрытия смены`
    : "До этой остановки нет проезда.";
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
  scene.setCurrentStop(shift.at);
  warehouseDialog.render(shift);
  hud.render(shift, Boolean(inProgress));
  tripPanel.hidden = Boolean(shift.endReason);
  findCar.hidden = Boolean(shift.endReason);
  if (!shift.endReason) return;
  menu.open = false;
  preview = null;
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
  parking = trip.destination.parking;
  roadside = null;
  shift = arriveAtStop(shift, trip.destination.id, trip.arrival);
  carLocation.textContent = trip.destination.label;
  status.value = `Прибыли · ${trip.destination.label}`;
  finishTrip();
  if (!shift.endReason) {
    showCurrentStop(trip.destination, true);
    if (trip.destination.id === "warehouse") openWarehouse();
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
  roadside = { trip, stop, graphOffset };
  carLocation.textContent = "На дороге";
  status.value = `Остановились · В пути ${formatDuration(stop.spentMinutes)}`;
  finishTrip();
  if (!shift.endReason) {
    showTripPanel("idle", "На дороге");
    ordersButton.focus({ preventScroll: true });
  }
}

function takeStopAction(action: ActionId) {
  const next = applyStopAction(shift, action, ruslanStoreTimes);
  if (next === shift) return;
  if (next.ruslanParking === "drive" && shift.ruslanParking === "walk") {
    const from = graph.pointAt(parking);
    parking = ruslanAlternateParking;
    const point = graph.pointAt(parking);
    const heading =
      (Math.atan2(point.y - from.y, point.x - from.x) * 180) / Math.PI;
    scene.placeCar(point, heading);
    carLocation.textContent = "Руслан · у второго подъезда";
  }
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
  onAction: takeStopAction,
  onFinish: () => {
    shift = finishShift(shift);
    renderShift();
  },
  onRestart: () => {
    shift = createShift();
    parking = warehouse.parking;
    roadside = null;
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
      void import("./game/quest-preview")
        .then(({ openQuestPreview }) => {
          const dialog = openQuestPreview(questPreview, ordersButton);
          if (!dialog || !scene.sys.isActive()) return;
          scene.sys.pause();
          dialog.addEventListener("close", () => scene.sys.resume(), {
            once: true,
          });
        })
        .catch(() => {
          status.value = "Не удалось открыть примерку встречи.";
        });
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

depart.addEventListener("click", () => {
  if (!preview || inProgress) return;
  const trip = preview;
  const next = leaveStop(shift, trip.destination.id, trip.route.minutes);
  if (next === shift) return;
  shift = next;
  preview = null;
  inProgress = trip;
  showTripPanel("driving", trip.destination.label);
  renderShift();
  stopDrive.disabled = false;
  carLocation.textContent = "В пути";
  status.value = `Прибытие в ${formatTime(trip.arrival)}`;
  const totalMinutes = trip.graphOffset + trip.route.minutes;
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
});

stopDrive.addEventListener("click", () => {
  if (!scene.stopDrive()) return;
  stopDrive.disabled = true;
  status.value = "Тормозим…";
});

new Phaser.Game(createGameConfig(parent, scene));
