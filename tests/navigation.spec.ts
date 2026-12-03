import { expect, test } from "@playwright/test";
import { createRoadGraph, type RoadKind } from "../src/city/navigation";

const a = { id: "a", x: 0, y: 0 };
const b = { id: "b", x: 120, y: 0 };
const c = { id: "c", x: 180, y: 0 };

function road(
  id: string,
  from: typeof a,
  to: typeof a,
  {
    kind = "local",
    bend = 0,
    bidirectional = true,
  }: {
    kind?: RoadKind;
    bend?: number;
    bidirectional?: boolean;
  } = {},
) {
  return {
    id,
    a: from.id,
    b: to.id,
    c1: [(2 * from.x + to.x) / 3, (2 * from.y + to.y) / 3 + bend],
    c2: [(from.x + 2 * to.x) / 3, (from.y + 2 * to.y) / 3 + bend],
    kind,
    bidirectional,
  };
}

test("routes between two parks inside the same curved road in either direction", () => {
  const graph = createRoadGraph({
    nodes: [a, b],
    edges: [road("curve", a, b, { bend: 40 })],
  });
  const from = { edgeId: "curve", t: 0.23 };
  const to = { edgeId: "curve", t: 0.79 };
  const forward = graph.findRoute(from, to);
  const reverse = graph.findRoute(to, from);

  expect(graph.pointAt({ edgeId: "curve", t: 0.5 })).toEqual({ x: 60, y: 30 });
  expect(forward?.minutes).toBe(2);
  expect(forward?.segments).toHaveLength(1);
  const points = forward?.segments[0].points ?? [];
  expect(points.length).toBeGreaterThan(2);
  expect(points[0]).toEqual(graph.pointAt(from));
  expect(points.at(-1)).toEqual(graph.pointAt(to));
  expect(reverse?.minutes).toBe(forward?.minutes);
  expect(reverse?.segments[0].points).toEqual([...points].reverse());
  expect(graph.findRoute(from, from)).toEqual({ segments: [], minutes: 0 });
});

test("respects a one-way edge when both parks are inside it", () => {
  const oneWay = road("one-way", a, b, { bidirectional: false });
  const start = { edgeId: oneWay.id, t: 0.2 };
  const end = { edgeId: oneWay.id, t: 0.8 };
  const directed = createRoadGraph({ nodes: [a, b], edges: [oneWay] });
  expect(directed.findRoute(start, end)?.segments).toHaveLength(1);
  expect(directed.findRoute(end, start)).toBeNull();

  const withReturn = createRoadGraph({
    nodes: [a, b],
    edges: [oneWay, road("return", b, a, { bend: -30, bidirectional: false })],
  });
  const detour = withReturn.findRoute(end, start);
  expect(detour?.segments).toHaveLength(3);
  expect(detour?.segments[0].points[0]).toEqual(withReturn.pointAt(end));
  expect(detour?.segments[2].points.at(-1)).toEqual(withReturn.pointAt(start));
});

test("keeps disconnected roads separate when their geometry touches", () => {
  const otherJunction = { ...b, id: "other-junction" };
  const graph = createRoadGraph({
    nodes: [a, b, c, otherJunction],
    edges: [road("first", a, b), road("second", otherJunction, c)],
  });

  expect(
    graph.findRoute({ edgeId: "first", t: 0.5 }, { edgeId: "second", t: 0.5 }),
  ).toBeNull();
});

test("chooses a longer parallel arterial by time and stops on the local approach", () => {
  const graph = createRoadGraph({
    nodes: [a, b, c],
    edges: [
      road("short", a, b),
      road("fast", a, b, { kind: "arterial", bend: 50 }),
      road("approach", b, c),
    ],
  });
  const from = { edgeId: "short", t: 0 };
  const to = { edgeId: "approach", t: 0.37 };
  const route = graph.findRoute(from, to);

  expect(graph.roads).toHaveLength(3);
  expect(route?.minutes).toBe(3);
  expect(route?.segments.map(({ kind }) => kind)).toEqual([
    "arterial",
    "local",
  ]);
  expect(route?.segments[0].points).toEqual(graph.roads[1].points);
  expect(route?.segments[0].points[0]).toEqual(graph.pointAt(from));
  expect(route?.segments[1].points.at(-1)).toEqual(graph.pointAt(to));
});

test("uses input order for equal costs and rounds minutes after adding all roads", () => {
  const middle = { id: "middle", x: 8, y: 0 };
  const end = { id: "end", x: 16, y: 0 };
  const graph = createRoadGraph({
    nodes: [a, middle, end],
    edges: [
      road("north", a, middle, { bend: -4 }),
      road("south", a, middle, { bend: 4 }),
      road("end", middle, end),
    ],
  });
  const route = graph.findRoute(
    { edgeId: "south", t: 0 },
    { edgeId: "end", t: 1 },
  );

  expect(route?.minutes).toBe(1);
  expect(route?.segments[0].points).toEqual(graph.roads[0].points);
});
