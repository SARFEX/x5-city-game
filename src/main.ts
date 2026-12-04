import Phaser from "phaser";
import {
  type CityStop,
  firstDestination,
  roadData,
  stops,
  warehouse,
  wideTurnZones,
  world,
} from "./city/city-data";
import { applyArterialLanes } from "./city/driving-lanes";
import { type DrivingRoute, roundIntersections } from "./city/intersections";
import { createRoadGraph, type Point } from "./city/navigation";
import { startAtRoadPosition } from "./city/route-resume";
import { CityScene, type DriveStop } from "./game/city-scene";
import { createGameConfig } from "./game/config";
import "./style.css";

interface Trip {
  destination: CityStop;
  route: DrivingRoute;
  start: number;
  arrival: number;
}

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing city element: ${selector}`);
  return found;
}

function formatTime(minutes: number): string {
  const whole = Math.floor(minutes);
  const hours = String(Math.floor(whole / 60) % 24).padStart(2, "0");
  const remainder = String(whole % 60).padStart(2, "0");
  return `${hours}:${remainder}`;
}

function formatSpent(minutes: number): string {
  const seconds = Math.floor(minutes * 60);
  if (seconds === 0) return "меньше 1 с";
  if (seconds < 60) return `${seconds} с`;
  const wholeMinutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder
    ? `${wholeMinutes} мин ${remainder} с`
    : `${wholeMinutes} мин`;
}

const graph = createRoadGraph(roadData);
const parent = element("#game");
const header = element(".city-header");
const controls = element(".city-controls");
const status = element<HTMLOutputElement>("#scene-status");
const clock = element<HTMLTimeElement>("#city-time");
const carLocation = element("#car-location");
const stopPicker = element(".stop-picker");
const destinationSelect = element<HTMLSelectElement>("#destination");
const duration = element("#trip-duration");
const tripMinutes = element("#trip-minutes");
const depart = element<HTMLButtonElement>("#depart");
const stopDrive = element<HTMLButtonElement>("#stop-drive");
const skip = element<HTMLButtonElement>("#skip-drive");
const retry = element<HTMLButtonElement>("#retry");
const roads = element<HTMLInputElement>("#show-roads");
const roadToggle = element(".road-toggle");

let parking = warehouse.parking;
let roadPosition: Point | null = null;
let minute = 15 * 60 + 40;
let preview: Trip | null = null;
let inProgress: Trip | null = null;

for (const stop of stops) {
  destinationSelect.add(new Option(stop.label, stop.id));
}

function selectStop(stop: CityStop) {
  if (inProgress) return;
  destinationSelect.value = stop.id;
  const route = graph.findRoute(parking, stop.parking);
  let drivingRoute =
    route &&
    roundIntersections(
      applyArterialLanes(route, world.height),
      world.height,
      wideTurnZones,
    );
  if (roadPosition && drivingRoute) {
    drivingRoute = startAtRoadPosition(drivingRoute, roadPosition, {
      point: graph.pointAt(parking),
      edgeId: parking.edgeId,
    });
  }
  preview = drivingRoute?.segments.length
    ? {
        destination: stop,
        route: drivingRoute,
        start: minute,
        arrival: minute + drivingRoute.minutes,
      }
    : null;
  scene.showRoute(preview?.route ?? null);
  depart.disabled = !preview;
  duration.hidden = !preview;
  if (preview) tripMinutes.textContent = `${preview.route.minutes} мин`;
  status.value = preview
    ? `Прибытие в ${formatTime(preview.arrival)}`
    : route
      ? "Машина уже здесь. Выберите другую остановку."
      : "До этой остановки нет проезда.";
}

function updateClock(value: number) {
  const time = formatTime(value);
  if (clock.dateTime === time) return;
  clock.dateTime = time;
  clock.textContent = time;
}

function finishTrip() {
  inProgress = null;
  updateClock(minute);
  destinationSelect.disabled = false;
  stopDrive.hidden = true;
  skip.hidden = true;
  depart.hidden = false;
  depart.disabled = true;
  scene.showRoute(null);
  destinationSelect.focus({ preventScroll: true });
}

function arrive(trip: Trip) {
  if (inProgress !== trip) return;
  parking = trip.destination.parking;
  roadPosition = null;
  minute = trip.arrival;
  carLocation.textContent = trip.destination.label;
  status.value = `Прибыли · ${trip.destination.label}`;
  finishTrip();
}

function stopOnRoad(trip: Trip, stop: DriveStop) {
  if (inProgress !== trip) return;
  const spent = trip.route.minutes * stop.progress;
  minute = trip.start + spent;
  parking = graph.nearestParking(stop.position, stop.segment.sourceEdges ?? []);
  roadPosition = stop.position;
  destinationSelect.value = "";
  carLocation.textContent = "На дороге";
  status.value = `Остановились · В пути ${formatSpent(spent)}`;
  finishTrip();
}

const scene = new CityScene({
  roads: graph.roads,
  start: graph.pointAt(warehouse.parking),
  onSelect: selectStop,
  onReady: () => {
    carLocation.textContent = warehouse.label;
    updateClock(minute);
    header.hidden = false;
    controls.hidden = false;
    stopPicker.hidden = false;
    depart.hidden = false;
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
  const stop = stops.find(
    (candidate) => candidate.id === destinationSelect.value,
  );
  if (stop) selectStop(stop);
});

depart.addEventListener("click", () => {
  if (!preview || inProgress) return;
  const trip = preview;
  preview = null;
  inProgress = trip;
  destinationSelect.disabled = true;
  duration.hidden = true;
  depart.hidden = true;
  stopDrive.hidden = false;
  stopDrive.disabled = false;
  skip.hidden = false;
  skip.disabled = false;
  carLocation.textContent = "В пути";
  status.value = `В пути · ${trip.destination.label} · ${formatTime(trip.arrival)}`;
  scene.drive(trip.route, {
    onProgress: (progress) => {
      if (inProgress === trip) {
        updateClock(trip.start + trip.route.minutes * progress);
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
