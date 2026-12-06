import { expect, test } from "@playwright/test";
import { createRoadGraph } from "../src/city/navigation";
import {
  endAtRouteMinute,
  startAtRoadPosition,
} from "../src/city/route-resume";

test("выбирает привязку по пройденной стоимости и сохраняет связность дороги", () => {
  const graph = createRoadGraph({
    nodes: [
      { id: "west", x: 0, y: 0 },
      { id: "east", x: 90, y: 0 },
      { id: "south", x: 45, y: 51 },
      { id: "north", x: 45, y: -39 },
    ],
    edges: [
      {
        id: "street",
        a: "west",
        b: "east",
        c1: [30, 0],
        c2: [60, 0],
        kind: "arterial",
        bidirectional: true,
      },
      {
        id: "crossing",
        a: "south",
        b: "north",
        c1: [45, 21],
        c2: [45, -9],
        kind: "local",
        bidirectional: true,
      },
    ],
  });
  const position = { x: 45, y: 6 };
  const origin = { edgeId: "street", t: 0 };
  const destination = { edgeId: "street", t: 1 };
  const original = graph.findRoute(origin, destination);
  if (!original) throw new Error("Улица недоступна");
  const spent = original.minutes / 2;
  const anchor = graph.parkingAt(original, spent);
  const route = graph.findRoute(anchor, destination);
  if (!route) throw new Error("Улица недоступна");
  expect(anchor).toEqual({ edgeId: "street", t: 0.5 });
  expect(spent + route.minutes).toBeCloseTo(original.minutes, 10);
  expect(graph.findRoute(anchor, { edgeId: "crossing", t: 1 })).toBeNull();
  const resumed = startAtRoadPosition(route, position, graph.pointAt(anchor));
  expect(resumed.minutes).toBe(route.minutes);
  expect(resumed.segments[0].points[0]).toBe(position);
  expect(resumed.segments[0].points[1].y).toBeGreaterThan(0);
  expect(resumed.segments.at(-1)?.points.at(-1)).toEqual(
    graph.pointAt(destination),
  );
  expect(resumed.segments[0].minutesAtPoints).toEqual(
    route.segments[0].minutesAtPoints,
  );
});

test("доводит машину до парковки при совпадении привязки и пункта назначения", () => {
  const point = { x: 30, y: 20 };
  const position = { x: 30, y: 25 };
  const route = { minutes: 0, segments: [] };
  expect(startAtRoadPosition(route, point, point)).toBe(route);
  const resumed = startAtRoadPosition(route, position, point);
  expect(resumed.segments[0].points).toEqual([position, point]);
  expect(resumed.minutes).toBe(0);
});

test("заканчивает подъезд в точке, соответствующей 80% дорожной стоимости", () => {
  const route = {
    minutes: 10,
    segments: [
      {
        kind: "local" as const,
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        minutesAtPoints: [0, 4],
      },
      {
        kind: "arterial" as const,
        points: [
          { x: 10, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 40 },
        ],
        minutesAtPoints: [0, 3, 6],
      },
    ],
  };
  const approach = endAtRouteMinute(route, route.minutes * 0.8);
  expect(approach.minutes).toBe(8);
  expect(approach.segments[0]).toBe(route.segments[0]);
  expect(approach.segments.at(-1)?.minutesAtPoints).toEqual([0, 3, 4]);
  const end = approach.segments.at(-1)?.points.at(-1);
  expect(end?.x).toBe(40);
  expect(end?.y).toBeCloseTo(40 / 3, 10);
});
