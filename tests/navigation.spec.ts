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
  if (!forward || !reverse) throw new Error("Curved road is disconnected");

  expect(graph.pointAt({ edgeId: "curve", t: 0.5 })).toEqual({ x: 60, y: 30 });
  expect(forward.segments).toHaveLength(1);
  const { points, minutesAtPoints } = forward.segments[0];
  expect(points.length).toBeGreaterThan(2);
  expect(points[0]).toEqual(graph.pointAt(from));
  expect(points.at(-1)).toEqual(graph.pointAt(to));
  expect(minutesAtPoints).toHaveLength(points.length);
  expect(minutesAtPoints[0]).toBe(0);
  expect(minutesAtPoints.at(-1)).toBe(forward.minutes);
  expect(reverse.minutes).toBe(forward.minutes);
  expect(reverse.segments[0].points).toEqual([...points].reverse());
  for (const [index, minute] of reverse.segments[0].minutesAtPoints.entries()) {
    expect(minute).toBeCloseTo(
      forward.minutes - minutesAtPoints[points.length - 1 - index],
      12,
    );
  }
  expect(graph.findRoute(from, from)).toEqual({
    from,
    to: from,
    segments: [],
    minutes: 0,
  });
});

test("curve cuts use one additive cost and its inverse in either travel direction", () => {
  const graph = createRoadGraph({
    nodes: [a, b],
    edges: [road("curve", a, b, { bend: 80 })],
  });
  const start = { edgeId: "curve", t: 0.137 };
  const split = { edgeId: "curve", t: 0.426 };
  const end = { edgeId: "curve", t: 0.894 };

  for (const [from, to] of [
    [start, end],
    [end, start],
  ]) {
    const whole = graph.findRoute(from, to);
    const first = graph.findRoute(from, split);
    const second = graph.findRoute(split, to);
    if (!whole || !first || !second)
      throw new Error("Curved road is disconnected");

    expect(first.minutes + second.minutes).toBeCloseTo(whole.minutes, 12);
    const parking = graph.parkingAt(whole, first.minutes);
    expect(parking.edgeId).toBe(split.edgeId);
    expect(parking.t).toBeCloseTo(split.t, 12);
    expect(graph.findRoute(parking, to)?.minutes).toBeCloseTo(
      whole.minutes - first.minutes,
      12,
    );
  }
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
  if (!route) throw new Error("Parallel arterial is disconnected");
  expect(route.minutes).toBeCloseTo(
    (graph.roads[1].minutesAtPoints?.at(-1) ?? 0) + (60 * 0.37) / 40,
    12,
  );
  expect(route?.segments.map(({ kind }) => kind)).toEqual([
    "arterial",
    "local",
  ]);
  expect(route?.segments[0].points).toEqual(graph.roads[1].points);
  expect(route?.segments[0].points[0]).toEqual(graph.pointAt(from));
  expect(route?.segments[1].points.at(-1)).toEqual(graph.pointAt(to));
  expect(graph.parkingAt(route, 0)).toEqual(from);
  expect(graph.parkingAt(route, route.minutes)).toEqual(to);
  const halfApproach = graph.parkingAt(
    route,
    route.minutes - (60 * 0.185) / 40,
  );
  expect(halfApproach.edgeId).toBe(to.edgeId);
  expect(halfApproach.t).toBeCloseTo(0.185, 12);
});

test("uses input order for equal costs and keeps sub-minute routes exact", () => {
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

  expect(route?.minutes).toBeCloseTo(
    (graph.roads[0].minutesAtPoints?.at(-1) ?? 0) + 8 / 40,
    12,
  );
  expect(route?.minutes).toBeLessThan(1);
  expect(route?.segments[0].points).toEqual(graph.roads[0].points);
});
