import { expect, test } from "@playwright/test";
import roadNetwork from "../src/city/assets/road-network.json" with {
  type: "json",
};
import { applyArterialLanes } from "../src/city/driving-lanes";
import { roundIntersections } from "../src/city/intersections";
import {
  createRoadGraph,
  type Point,
  type Route,
} from "../src/city/navigation";

const worldHeight = 1646;

function localRoute(...vertices: Point[]): Route {
  return {
    minutes: 7,
    segments: vertices.slice(1).map((end, index) => {
      const start = vertices[index];
      const steps = Math.ceil(distance(start, end) / 4);
      const points = Array.from({ length: steps + 1 }, (_, step) => ({
        x: start.x + ((end.x - start.x) * step) / steps,
        y: start.y + ((end.y - start.y) * step) / steps,
      }));
      return { kind: "local", points };
    }),
  };
}

function distance(from: Point, to: Point): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function routePoints(route: Route): Point[] {
  return route.segments.flatMap(({ points }, index) =>
    index === 0 ? points : points.slice(1),
  );
}

function routeLength(points: readonly Point[]): number {
  return points.slice(1).reduce((sum, point, index) => {
    return sum + distance(points[index], point);
  }, 0);
}

function largestHeadingChange(points: readonly Point[]): number {
  return Math.max(
    ...points.slice(1, -1).map((point, index) => {
      const before = points[index];
      const after = points[index + 2];
      const incomingX = point.x - before.x;
      const incomingY = point.y - before.y;
      const outgoingX = after.x - point.x;
      const outgoingY = after.y - point.y;
      const cross = incomingX * outgoingY - incomingY * outgoingX;
      const dot = incomingX * outgoingX + incomingY * outgoingY;
      return (Math.abs(Math.atan2(cross, dot)) * 180) / Math.PI;
    }),
  );
}

function expectContinuousRoute(input: Route, output: Route): void {
  expect(output.minutes).toBe(input.minutes);
  expect(output.segments[0].points[0]).toEqual(input.segments[0].points[0]);
  expect(output.segments.at(-1)?.points.at(-1)).toEqual(
    input.segments.at(-1)?.points.at(-1),
  );
  for (const [index, segment] of output.segments.slice(1).entries()) {
    expect(segment.points[0]).toEqual(output.segments[index].points.at(-1));
  }
}

test("скругляет поворот на 90° и сохраняет прямые участки проезда", () => {
  const corner = { x: 220, y: 200 };
  const route = localRoute({ x: 100, y: 200 }, corner, { x: 220, y: 320 });
  const rounded = roundIntersections(route, worldHeight);
  const before = routePoints(route);
  const after = routePoints(rounded);
  const outsideIntersection = (point: Point) => distance(point, corner) > 30;

  expectContinuousRoute(route, rounded);
  expect(after.filter(outsideIntersection)).toEqual(
    before.filter(outsideIntersection),
  );
  expect(after).not.toContainEqual(corner);
  expect(routeLength(after)).toBeLessThan(routeLength(before));
  expect(largestHeadingChange(after)).toBeLessThan(30);
  for (const point of after) {
    expect(point.x).toBeLessThanOrEqual(corner.x);
    expect(point.y).toBeGreaterThanOrEqual(corner.y);
  }
});

test("проходит соседние повороты в порядке маршрута без возврата или разрыва", () => {
  const first = { x: 220, y: 200 };
  const second = { x: 220, y: 212 };
  const route = localRoute({ x: 100, y: 200 }, first, second, {
    x: 340,
    y: 212,
  });
  const rounded = roundIntersections(route, worldHeight);
  const points = routePoints(rounded);

  expectContinuousRoute(route, rounded);
  expect(points).not.toContainEqual(first);
  expect(points).not.toContainEqual(second);
  expect(largestHeadingChange(points)).toBeLessThan(60);
  for (const [index, point] of points.slice(1).entries()) {
    const previous = points[index];
    expect(point.x).toBeGreaterThanOrEqual(previous.x - 1e-8);
    expect(point.y).toBeGreaterThanOrEqual(previous.y - 1e-8);
    expect(distance(previous, point)).toBeLessThan(8);
  }
});

test("скругляет поворот от Леры к складу в пределах перекрёстка", () => {
  const graph = createRoadGraph(roadNetwork);
  const lera = { edgeId: "emx5zn3y19w68n", t: 0.48 };
  const warehouse = { edgeId: "emx5ydes5pziq7", t: 0.28 };
  const junction = roadNetwork.nodes.find(({ id }) => id === "n57");
  const route = graph.findRoute(lera, warehouse);
  if (!junction || !route)
    throw new Error("Маршрут через перекрёсток недоступен");

  const center = { x: junction.x, y: junction.y };
  const maxSetback = 50;
  const lanes = applyArterialLanes(route, worldHeight);
  const rounded = roundIntersections(lanes, worldHeight, [
    { center, maxSetback },
  ]);
  const before = routePoints(lanes);
  const after = routePoints(rounded);
  const nearJunction = (point: Point) => distance(point, center) <= maxSetback;
  const onApproaches = (point: Point) => {
    const radius = distance(point, center);
    return radius > maxSetback && radius < 2 * maxSetback;
  };

  expectContinuousRoute(route, rounded);
  expect(lanes.segments.map(({ minutesAtPoints }) => minutesAtPoints)).toEqual(
    route.segments.map(({ minutesAtPoints }) => minutesAtPoints),
  );
  let tripMinutes = 0;
  for (const { points, minutesAtPoints, maneuver } of rounded.segments) {
    if (!minutesAtPoints)
      throw new Error("Участок проезда потерял время графа");
    expect(minutesAtPoints).toHaveLength(points.length);
    expect(minutesAtPoints[0]).toBe(0);
    const minutes = minutesAtPoints[minutesAtPoints.length - 1];
    const length = routeLength(points);
    let distanceAlong = 0;
    for (let i = 1; i < points.length; i++) {
      expect(minutesAtPoints[i]).toBeGreaterThanOrEqual(minutesAtPoints[i - 1]);
      if (maneuver) {
        distanceAlong += distance(points[i - 1], points[i]);
        expect(minutesAtPoints[i]).toBeCloseTo(
          (distanceAlong / length) * minutes,
          12,
        );
      }
    }
    tripMinutes += minutes;
  }
  expect(tripMinutes).toBeCloseTo(route.minutes, 12);
  expect(after[0]).toEqual(graph.pointAt(lera));
  expect(after.at(-1)).toEqual(graph.pointAt(warehouse));
  expect(before).toContainEqual(center);
  expect(after).not.toContainEqual(center);
  const turn = after.filter(nearJunction);
  expect(turn.length).toBeGreaterThan(2);
  expect(largestHeadingChange(before.filter(nearJunction))).toBeGreaterThan(
    150,
  );
  expect(largestHeadingChange(turn)).toBeLessThan(90);
  expect(after.filter(onApproaches)).toEqual(before.filter(onApproaches));
});
