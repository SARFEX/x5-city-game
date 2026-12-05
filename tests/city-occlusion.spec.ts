import { expect, test } from "@playwright/test";
import type { CarFrame } from "../src/city/city-data";
import type { RoadSegment } from "../src/city/navigation";
import { cityDepth, planOcclusion } from "../src/game/city-occlusion";

const world = { width: 160, height: 130 };
const frame: CarFrame = {
  x: 0,
  y: 0,
  width: 160,
  height: 140,
  pivotX: 80,
  pivotY: 100,
  screenAngle: 0,
  scale: 1,
};

function road(y: number, left = 40, right = 75): RoadSegment {
  return {
    kind: "local",
    points: [
      { x: left, y },
      { x: right, y },
    ],
  };
}

function alphaMask() {
  const image: ImageData = {
    ...world,
    colorSpace: "srgb",
    data: new Uint8ClampedArray(world.width * world.height * 4),
  };
  const pixel = (x: number, y: number) => y * world.width + x;
  function setAlpha(x: number, y: number, alpha: number) {
    image.data[pixel(x, y) * 4 + 3] = alpha;
  }
  function silhouette(
    left: number,
    top: number,
    right: number,
    bottom: number,
  ) {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) setAlpha(x, y, 255);
    }
  }

  function compile(roads: RoadSegment[]) {
    const plan = planOcclusion(image, world, roads, [], [frame]);
    return {
      ...plan,
      bandAt: (x: number, y: number) =>
        plan.bands.find(({ id }) => id === plan.pixels[pixel(x, y)]),
    };
  }

  return { setAlpha, silhouette, compile };
}

test("одно дерево перекрывает дальнюю полосу и остаётся позади машины на ближней", () => {
  const farRoadY = 49;
  const nearRoadY = 69;
  const mask = alphaMask();
  mask.silhouette(50, 48, 61, 61);
  const tree = mask.compile([road(farRoadY), road(nearRoadY)]).bandAt(55, 53);

  expect(tree).toBeTruthy();
  if (!tree) return;
  const depth = cityDepth(tree.groundY, world.height);
  expect(depth).toBeGreaterThan(cityDepth(farRoadY, world.height));
  expect(depth).toBeLessThan(cityDepth(nearRoadY, world.height));
});

test("убирает силуэт без дороги, с которой машина могла бы проехать позади него", () => {
  const mask = alphaMask();
  mask.silhouette(50, 48, 61, 61);
  const result = mask.compile([road(80), road(8), road(49, 100, 147)]);

  expect(result.bands).toHaveLength(0);
  expect(result.bandAt(55, 53)).toBeUndefined();
});

test("считает глубину отдельно для двух силуэтов в одном столбце", () => {
  const mask = alphaMask();
  mask.silhouette(50, 20, 61, 35);
  mask.silhouette(50, 66, 61, 81);
  const result = mask.compile([road(24), road(70)]);

  expect(result.bands).toHaveLength(2);
  const upper = result.bandAt(55, 27);
  const lower = result.bandAt(55, 74);
  expect(upper?.groundY).toBeGreaterThan(24);
  expect(upper?.groundY).toBeLessThan(45);
  expect(lower?.groundY).toBeGreaterThan(70);
  expect(lower?.groundY).toBeLessThan(90);
  expect(result.bandAt(55, 50)).toBeUndefined();
});

test("сохраняет прозрачный просвет и полупрозрачную кромку силуэта", () => {
  const mask = alphaMask();
  mask.silhouette(50, 48, 61, 61);
  mask.setAlpha(54, 54, 0);
  mask.setAlpha(54, 47, 64);
  mask.setAlpha(54, 62, 64);
  const result = mask.compile([road(53)]);

  expect(result.bands).toEqual([
    expect.objectContaining({ x: 50, y: 47, width: 12, height: 16 }),
  ]);
  expect(result.bandAt(54, 54)).toBeUndefined();
  expect(result.bandAt(54, 47)?.id).toBe(result.bandAt(54, 62)?.id);
  expect(result.bandAt(54, 62)).toBeDefined();
  expect(result.bandAt(54, 63)).toBeUndefined();
});
