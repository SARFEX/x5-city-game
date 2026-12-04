import type { StopId } from "../game/shift";
import carUrl from "./assets/car-360.webp";
import calibration from "./assets/car-calibration.json";
import mapUrl from "./assets/map.webp";
import overlayUrl from "./assets/map-overlay.webp";
import roadNetwork from "./assets/road-network.json";
import type { Parking, Point } from "./navigation";

export interface CarFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
  screenAngle: number;
  scale: number;
}

export interface CityStop {
  id: StopId;
  label: string;
  position: Point;
  parking: Parking;
}

export const cityAssets = { mapUrl, overlayUrl, carUrl };
export const world = { width: 928, height: 1646, overlayOffsetY: 0 };
export const roadData: unknown = roadNetwork;
export const carFrames: readonly CarFrame[] = calibration.frames;

// The wide intersection south of X5 has room for a deeper turnaround.
export const wideTurnZones = roadNetwork.nodes
  .filter(({ id }) => id === "n57")
  .map((center) => ({ center, maxSetback: 50 }));

export const warehouse: CityStop = {
  id: "warehouse",
  label: "Склад X5",
  position: { x: 431, y: 737 },
  parking: { edgeId: "emx5ydes5pziq7", t: 0.28 },
};

export const firstDestination: CityStop = {
  id: "pavel",
  label: "Павел Ильич",
  position: { x: 129, y: 1220 },
  parking: { edgeId: "emx5yfrd5pafw0", t: 0.28 },
};

export const ruslanAlternateParking: Parking = {
  edgeId: "emx5y2qwut0a2q",
  t: 0.97,
};

export const stops: readonly CityStop[] = [
  warehouse,
  {
    id: "store",
    label: "Пятёрочка",
    position: { x: 715, y: 869 },
    parking: { edgeId: "emx5ycko3kvypz", t: 0.79 },
  },
  {
    id: "oksana",
    label: "Оксана",
    position: { x: 902, y: 1041 },
    parking: { edgeId: "emx5yraylcr40a", t: 0.54 },
  },
  {
    id: "tamara",
    label: "Тамара",
    position: { x: 631, y: 622 },
    parking: { edgeId: "emx5ymztba818c", t: 0.43 },
  },
  {
    id: "lera",
    label: "Лера",
    position: { x: 683, y: 1101 },
    parking: { edgeId: "emx5zn3y19w68n", t: 0.48 },
  },
  {
    id: "ruslan",
    label: "Руслан",
    position: { x: 256, y: 628 },
    parking: { edgeId: "emx5y2qwut0a2q", t: 0.04 },
  },
  firstDestination,
];
