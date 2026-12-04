import Phaser from "phaser";
import {
  type CityStop,
  firstDestination,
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
} from "./game/shift";
import {
  createShiftHud,
  element,
  formatDuration,
  formatTime,
  stopPreview,
} from "./game/shift-hud";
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
const controls = element(".city-controls");
const status = element<HTMLOutputElement>("#scene-status");
const clock = element<HTMLTimeElement>("#city-time");
const carLocation = element("#car-location");
const stopPicker = element(".stop-picker");
const previewDetails = element("#stop-preview");
const destinationSelect = element<HTMLSelectElement>("#destination");
const duration = element("#trip-duration");
const tripMinutes = element("#trip-minutes");
const depart = element<HTMLButtonElement>("#depart");
const closeRoute = element<HTMLButtonElement>("#close-route");
const stopDrive = element<HTMLButtonElement>("#stop-drive");
const skip = element<HTMLButtonElement>("#skip-drive");
const retry = element<HTMLButtonElement>("#retry");
const roads = element<HTMLInputElement>("#show-roads");
const roadToggle = element(".road-toggle");

let parking = warehouse.parking;
let roadside: { trip: Trip; stop: DriveStop; graphOffset: number } | null =
  null;
let shift = createShift();
let preview: Trip | null = null;
let inProgress: Trip | null = null;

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

for (const stop of stops) {
  destinationSelect.add(new Option(stop.label, stop.id));
}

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

function showCurrentStop(stop: CityStop, focus = false) {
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
  hud.showOrders(false);
  destinationSelect.value = stop.id;
  const here = shift.at === stop.id;
  const planned = here ? null : planTrip(stop);
  preview = planned?.route.segments.length ? planned : null;
  const canDepart = Boolean(preview && canTravel(shift, preview.route.minutes));
  scene.showRoute(preview?.route ?? null);
  depart.disabled = !canDepart;
  closeRoute.hidden = !preview;
  duration.hidden = !preview;
  if (preview) tripMinutes.textContent = formatDuration(preview.route.minutes);
  previewDetails.textContent = planned
    ? stopPreview(shift, stop, planned.arrival)
    : "";
  previewDetails.hidden = !previewDetails.textContent || shift.at === stop.id;
  status.value = preview
    ? canDepart
      ? `Прибытие в ${formatTime(preview.arrival)}`
      : `Прибытие в ${formatTime(preview.arrival)} · После закрытия смены`
    : here
      ? "Машина уже здесь. Выберите другую остановку."
      : "До этой остановки нет проезда.";
  if (here) showCurrentStop(stop, focus);
  else {
    hud.showStop(null);
    if (focus) destinationSelect.focus({ preventScroll: true });
  }
}

function closePreview() {
  if (!preview) return;
  preview = null;
  destinationSelect.value = "";
  scene.showRoute(null);
  duration.hidden = true;
  previewDetails.hidden = true;
  closeRoute.hidden = true;
  depart.disabled = true;
  status.value = "Выберите остановку.";
  destinationSelect.focus({ preventScroll: true });
}

function updateClock(value: number) {
  const time = formatTime(value);
  if (clock.dateTime === time) return;
  clock.dateTime = time;
  const visible = time.slice(0, 5);
  if (clock.textContent !== visible) clock.textContent = visible;
}

function renderShift() {
  updateClock(shift.minute);
  hud.render(shift, Boolean(inProgress));
  stopPicker.hidden = Boolean(shift.endReason);
  if (!shift.endReason) return;
  preview = null;
  duration.hidden = true;
  depart.hidden = true;
  closeRoute.hidden = true;
  hud.showStop(null);
  scene.showRoute(null);
}

function finishTrip() {
  inProgress = null;
  destinationSelect.disabled = false;
  stopDrive.hidden = true;
  skip.hidden = true;
  depart.hidden = false;
  depart.disabled = true;
  scene.showRoute(null);
  renderShift();
}

function arrive(trip: Trip) {
  if (inProgress !== trip) return;
  parking = trip.destination.parking;
  roadside = null;
  shift = arriveAtStop(shift, trip.destination.id, trip.arrival);
  carLocation.textContent = trip.destination.label;
  previewDetails.hidden = true;
  status.value = `Прибыли · ${trip.destination.label}`;
  finishTrip();
  if (!shift.endReason) showCurrentStop(trip.destination, true);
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
  destinationSelect.value = "";
  carLocation.textContent = "На дороге";
  status.value = `Остановились · В пути ${formatDuration(stop.spentMinutes)}`;
  finishTrip();
  if (!shift.endReason) destinationSelect.focus({ preventScroll: true });
}

function takeStopAction(action: ActionId) {
  const next = applyStopAction(shift, action, ruslanStoreTimes);
  if (next === shift) return;
  if (next.ruslanParking === "drive" && shift.ruslanParking === "walk") {
    const from = graph.pointAt(parking);
    parking = ruslanAlternateParking;
    const point = graph.pointAt(parking);
    scene.placeCar(point, Math.atan2(point.y - from.y, point.x - from.x));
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
    carLocation.textContent = warehouse.label;
    depart.hidden = false;
    renderShift();
    selectStop(firstDestination, true);
  },
});

const scene = new CityScene({
  roads: graph.roads,
  start: graph.pointAt(warehouse.parking),
  onSelect: selectStop,
  onReady: () => {
    carLocation.textContent = warehouse.label;
    header.hidden = false;
    controls.hidden = false;
    depart.hidden = false;
    renderShift();
    scene.setRoadsVisible(roads.checked);
    selectStop(firstDestination);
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
element("#find-car").addEventListener("click", () => scene.focusCar());
retry.addEventListener("click", () => location.reload());

destinationSelect.addEventListener("change", () => {
  const stop = cityStops.get(destinationSelect.value);
  if (stop) selectStop(stop);
});
closeRoute.addEventListener("click", closePreview);
element(".trip-panel").addEventListener("keydown", (event) => {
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
  renderShift();
  hud.showStop(null);
  previewDetails.hidden = true;
  destinationSelect.disabled = true;
  duration.hidden = true;
  depart.hidden = true;
  closeRoute.hidden = true;
  stopDrive.hidden = false;
  stopDrive.disabled = false;
  skip.hidden = false;
  skip.disabled = false;
  carLocation.textContent = "В пути";
  status.value = `В пути · ${trip.destination.label} · ${formatTime(trip.arrival)}`;
  scene.drive(trip.route, {
    onTime: (spentMinutes) => {
      if (inProgress === trip) {
        updateClock(trip.start + spentMinutes);
      }
    },
    onArrival: () => arrive(trip),
    onStop: (stop) => stopOnRoad(trip, stop),
  });
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scene.finishDrive();
  } else {
    stopDrive.focus({ preventScroll: true });
  }
});

stopDrive.addEventListener("click", () => {
  if (!scene.stopDrive()) return;
  stopDrive.disabled = true;
  skip.disabled = true;
  status.value = "Тормозим…";
});

skip.addEventListener("click", () => scene.finishDrive());

new Phaser.Game(createGameConfig(parent, scene));
