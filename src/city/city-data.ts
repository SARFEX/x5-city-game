import type { StopId } from "../game/shift";
import blueCarUrl from "./assets/car-blue-360.webp";
import calibration from "./assets/car-calibration.json";
import darkgrayCarUrl from "./assets/car-darkgray-360.webp";
import eliteBlackCarUrl from "./assets/car-elite-black-360.webp";
import grayCarUrl from "./assets/car-gray-360.webp";
import lightgrayCarUrl from "./assets/car-lightgray-360.webp";
import carUrl from "./assets/car-player-x5-360.webp";
import redCarUrl from "./assets/car-red-360.webp";
import whiteCarUrl from "./assets/car-white-360.webp";
import taxiUrl from "./assets/car-yellow-taxi-360.webp";
import mapUrl from "./assets/map-hd.webp";
import overlayMaskUrl from "./assets/map-hd-occlusion.png";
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

export const cityAssets = { mapUrl, overlayMaskUrl, carUrl };
export const trafficCarUrls = [
  blueCarUrl,
  darkgrayCarUrl,
  eliteBlackCarUrl,
  grayCarUrl,
  lightgrayCarUrl,
  redCarUrl,
  whiteCarUrl,
  taxiUrl,
];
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
  position: { x: 405, y: 784 },
  parking: { edgeId: "emx5ydes5pziq7", t: 0.28 },
};

export const firstDestination: CityStop = {
  id: "pavel",
  label: "Павел Ильич",
  position: { x: 297, y: 285 },
  parking: { edgeId: "emx5y8u7e2ihkn", t: 0.88 },
};

export const ruslanAlternateParking: Parking = {
  edgeId: "emx5y2qwu6052j",
  t: 0.25,
};

export const stops: readonly CityStop[] = [
  warehouse,
  {
    id: "store",
    label: "Пятёрочка",
    position: { x: 741, y: 902 },
    parking: { edgeId: "emx5ycko3kvypz", t: 0.87 },
  },
  {
    id: "oksana",
    label: "Оксана",
    position: { x: 129, y: 1220 },
    parking: { edgeId: "emx5yfrd5pafw0", t: 0.28 },
  },
  {
    id: "tamara",
    label: "Тамара",
    position: { x: 653, y: 622 },
    parking: { edgeId: "emx5ymztba818c", t: 0.56 },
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
    position: { x: 153, y: 488 },
    parking: { edgeId: "emx5y4ttr9pr5s", t: 0.85 },
  },
  firstDestination,
];
