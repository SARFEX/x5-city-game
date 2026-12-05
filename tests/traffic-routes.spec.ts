import { expect, test } from "@playwright/test";
import roadNetwork from "../src/city/assets/road-network.json" with {
  type: "json",
};
import {
  createRoadGraph,
  type Parking,
  type Point,
} from "../src/city/navigation";
import { createTrafficRoutes } from "../src/city/traffic-routes";

const width = 928;
const height = 1646;
const outsideMap = ({ x, y }: Point) => Math.max(-x, x - width, -y, y - height);
const parking: readonly Parking[] = [
  { edgeId: "emx5ydes5pziq7", t: 0.28 },
  { edgeId: "emxaq3a2b537zd", t: 0.98 },
  { edgeId: "emxaq6uaut789a", t: 0.585 },
  { edgeId: "emx5yfrd5pafw0", t: 0.28 },
  { edgeId: "emxapuc134p5pr", t: 0.22 },
  { edgeId: "emx5zn3y19w68n", t: 0.48 },
  { edgeId: "emx5y4ttr9pr5s", t: 0.8 },
  { edgeId: "emx5y2qwu6052j", t: 0.25 },
];

const graph = createRoadGraph(roadNetwork);
const turnZones = roadNetwork.nodes
  .filter(({ id }) => id === "n57")
  .map((center) => ({ center, maxSetback: 50 }));
const routes = createTrafficRoutes(graph, height, turnZones, parking);

test("сквозной трафик использует разные выезды и заканчивает движение за краем карты", () => {
  const entrances = new Set<string>();
  const exits = new Set<string>();
  for (const { segments, roadIds } of routes) {
    const start = segments[0].points[0];
    const finish = segments.at(-1)?.points.at(-1);
    if (!finish) throw new Error("У маршрута трафика нет выезда");
    entrances.add(`${start.x},${start.y}`);
    exits.add(`${finish.x},${finish.y}`);
    expect(outsideMap(start)).toBeGreaterThan(30);
    expect(outsideMap(finish)).toBeGreaterThan(30);
    expect(Math.hypot(start.x - finish.x, start.y - finish.y)).toBeGreaterThan(
      60,
    );
    expect(new Set(roadIds).size).toBe(roadIds.length);
    for (const [index, segment] of segments.entries()) {
      expect(segment.minutesAtPoints).toHaveLength(segment.points.length);
      if (index > 0) {
        expect(segment.points[0]).toEqual(segments[index - 1].points.at(-1));
      }
    }
  }
  expect(routes.length).toBeGreaterThanOrEqual(90);
  expect(entrances.size).toBeGreaterThanOrEqual(8);
  expect(exits.size).toBeGreaterThanOrEqual(8);
});

test("сквозные магистрали и дворовые проезды доступны для трафика, парковки свободны", () => {
  const used = new Set(routes.flatMap(({ roadIds }) => roadIds));
  // The northern spur at n5 and the disconnected fork near n17 have no through traffic.
  const northernSpurs = ["emxaq4lfxpyon8", "emxaq9qxvbzhk8"];
  const arterials = graph.roads.filter(
    ({ kind, from }) =>
      kind === "arterial" && !northernSpurs.includes(from.edgeId),
  );
  const usedLocal = graph.roads.filter(
    ({ kind, from }) => kind === "local" && used.has(from.edgeId),
  );
  expect(arterials.filter(({ from }) => !used.has(from.edgeId))).toEqual([]);
  for (const id of northernSpurs) expect(used.has(id)).toBe(false);
  expect(usedLocal.length).toBeGreaterThanOrEqual(15);
  for (const { edgeId } of parking) expect(used.has(edgeId)).toBe(false);

  const aroundPavilion = routes.filter(
    ({ roadIds }) =>
      roadIds.includes("emx5ytwmdh6gkr") && roadIds.includes("emx5zjyiv30xxz"),
  );
  expect(aroundPavilion).toHaveLength(2);
  expect(aroundPavilion[0].roadIds).toEqual(
    [...aroundPavilion[1].roadIds].reverse(),
  );

  const parkingPoints = parking.map((point) => graph.pointAt(point));
  for (const { segments } of routes) {
    for (const { points } of segments) {
      expect(
        points.some(({ x, y }) =>
          parkingPoints.some(
            (parking) => Math.hypot(x - parking.x, y - parking.y) < 26,
          ),
        ),
      ).toBe(false);
    }
  }
});

test("приоритетные маршруты проходят по верхней набережной, западным магистралям и центру", () => {
  const north = routes.filter(({ regions }) => regions.includes("north"));
  const west = routes.filter(({ regions }) => regions.includes("west"));
  const center = routes.filter(({ regions }) => regions.includes("center"));

  expect(north.length).toBeGreaterThanOrEqual(4);
  expect(
    north.every(
      ({ roadIds }) => roadIds.includes("e14") && roadIds.includes("e21"),
    ),
  ).toBe(true);
  expect(west.some(({ roadIds }) => roadIds.includes("emx569s05o36yf"))).toBe(
    true,
  );
  expect(west.some(({ roadIds }) => roadIds.includes("emx56l2xkwrzcz"))).toBe(
    true,
  );
  expect(
    center.some(
      ({ roadIds, regions }) =>
        roadIds.includes("e57") &&
        roadIds.includes("e128") &&
        regions.length === 1,
    ),
  ).toBe(true);
  expect(center.some(({ regions }) => regions.includes("west"))).toBe(true);
  expect(routes.some(({ regions }) => regions.length === 0)).toBe(true);
});
