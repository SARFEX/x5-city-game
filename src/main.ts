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
import { createRoadGraph } from "./city/navigation";
import { CityScene } from "./game/city-scene";
import { createGameConfig } from "./game/config";
import "./style.css";

interface Trip {
  destination: CityStop;
  route: DrivingRoute;
  arrival: number;
}

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing city element: ${selector}`);
  return found;
}

function formatTime(minutes: number): string {
  const hours = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
  const remainder = String(minutes % 60).padStart(2, "0");
  return `${hours}:${remainder}`;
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
const depart = element<HTMLButtonElement>("#depart");
const skip = element<HTMLButtonElement>("#skip-drive");
const retry = element<HTMLButtonElement>("#retry");
const roads = element<HTMLInputElement>("#show-roads");
const roadToggle = element(".road-toggle");

let currentStop = warehouse;
let minute = 15 * 60 + 40;
let preview: Trip | null = null;
let inProgress: Trip | null = null;

for (const stop of stops) {
  destinationSelect.add(new Option(stop.label, stop.id));
}

function selectStop(stop: CityStop) {
  if (inProgress) return;
  destinationSelect.value = stop.id;
  const route = graph.findRoute(currentStop.parking, stop.parking);
  preview = route?.minutes
    ? {
        destination: stop,
        route: roundIntersections(
          applyArterialLanes(route, world.height),
          world.height,
          wideTurnZones,
        ),
        arrival: minute + route.minutes,
      }
    : null;
  scene.showRoute(preview?.route ?? null);
  depart.disabled = !preview;
  status.value = preview
    ? `${preview.route.minutes} мин · Прибытие в ${formatTime(preview.arrival)}`
    : route
      ? "Машина уже здесь. Выберите другую остановку."
      : "До этой остановки нет проезда.";
}

function arrive(trip: Trip) {
  if (inProgress !== trip) return;
  inProgress = null;
  currentStop = trip.destination;
  minute = trip.arrival;
  clock.dateTime = formatTime(minute);
  clock.textContent = clock.dateTime;
  carLocation.textContent = currentStop.label;
  destinationSelect.disabled = false;
  skip.hidden = true;
  depart.hidden = false;
  depart.disabled = true;
  scene.showRoute(null);
  status.value = `Прибыли · ${currentStop.label}`;
  destinationSelect.focus({ preventScroll: true });
}

const scene = new CityScene({
  roads: graph.roads,
  start: graph.pointAt(warehouse.parking),
  onSelect: selectStop,
  onReady: () => {
    carLocation.textContent = warehouse.label;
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
  depart.hidden = true;
  skip.hidden = false;
  carLocation.textContent = "В пути";
  status.value = `В пути · ${trip.destination.label} · ${formatTime(trip.arrival)}`;
  scene.drive(trip.route, () => arrive(trip));
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scene.finishDrive();
  }
});

skip.addEventListener("click", () => scene.finishDrive());

new Phaser.Game(createGameConfig(parent, scene));
