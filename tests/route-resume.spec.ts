import { expect, test } from "@playwright/test";
import { createRoadGraph } from "../src/city/navigation";
import { startAtRoadPosition } from "../src/city/route-resume";

test("привязывает остановку к дороге текущей поездки на пересечении линий графа", () => {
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
  const anchor = graph.nearestParking(position, ["street"]);
  const destination = { edgeId: "street", t: 1 };
  const route = graph.findRoute(anchor, destination);
  if (!route) throw new Error("Улица недоступна");
  expect(anchor).toEqual({ edgeId: "street", t: 0.5 });
  expect(graph.findRoute(anchor, { edgeId: "crossing", t: 1 })).toBeNull();
  const resumed = startAtRoadPosition(route, position, {
    point: graph.pointAt(anchor),
    edgeId: anchor.edgeId,
  });
  expect(resumed.minutes).toBe(route.minutes);
  expect(resumed.segments[0].points[0]).toBe(position);
  expect(resumed.segments[0].points[1].y).toBeGreaterThan(0);
  expect(resumed.segments.at(-1)?.points.at(-1)).toEqual(
    graph.pointAt(destination),
  );
  expect(resumed.segments[0].sourceEdges).toEqual(["street"]);
});

test("доводит машину до парковки при совпадении привязки и пункта назначения", () => {
  const point = { x: 30, y: 20 };
  const position = { x: 30, y: 25 };
  const anchor = { point, edgeId: "street" };
  const route = { minutes: 0, segments: [] };
  expect(startAtRoadPosition(route, point, anchor)).toBe(route);
  const resumed = startAtRoadPosition(route, position, anchor);
  expect(resumed.segments[0].points).toEqual([position, point]);
  expect(resumed.minutes).toBe(0);
});
