import { applyArterialLanes } from "./driving-lanes";
import { type DrivingRoute, roundIntersections } from "./intersections";
import type {
  GraphRoute,
  Parking,
  Point,
  RoadGraph,
  Route,
} from "./navigation";

// Road ends with a visible continuation at the edge of the city illustration.
const trafficPortals: readonly Parking[] = [
  { edgeId: "e32", t: 1 }, // East, river embankment
  { edgeId: "e26", t: 1 }, // East, river bridge
  { edgeId: "emx56n17n27tss", t: 1 },
  { edgeId: "e137", t: 0 },
  { edgeId: "emx5yqyk6qp5am", t: 1 },
  { edgeId: "e154", t: 1 },
  { edgeId: "e232", t: 1 }, // South
  { edgeId: "emx56l2xkwrzcz", t: 1 }, // West, lower avenue
  { edgeId: "emx5ye5xcfdu0r", t: 1 }, // West, central avenue
];

const extensionLength = 72;
const parkingClearance = 36;
// The upper embankment is above the river bridge. The west zone reaches
// the avenue at the edge without including the central warehouse junction.
const upperRoadFraction = 0.19;
const westRoadBoundary = 250;
// The warehouse and the main junction between the eastern arc and western avenues.
const centralRoadLeft = 290;
const centralRoadRight = 600;
const centralRoadTopFraction = 0.49;
const centralRoadBottomFraction = 0.64;
const minimumRegionalDistance = 150;
// Both sides of the pavilion in the southern residential quarter lead through.
const southDirectRoad = "emx5yvfqkdj6ke";
const southPavilionRoads = ["emx5ytwmdh6gkr", "emx5zjyiv30xxz"];

export type TrafficRegion = "north" | "west" | "center";

export interface TrafficRoute extends DrivingRoute {
  roadIds: readonly string[];
  regions: readonly TrafficRegion[];
}

function regionsAlong(route: GraphRoute, worldHeight: number): TrafficRegion[] {
  let north = 0;
  let west = 0;
  let center = 0;
  const centralRoadTop = worldHeight * centralRoadTopFraction;
  const centralRoadBottom = worldHeight * centralRoadBottomFraction;
  for (const { kind, points } of route.segments) {
    if (kind !== "arterial") continue;
    for (let i = 1; i < points.length; i++) {
      const { x, y } = points[i];
      const previous = points[i - 1];
      const distance = Math.hypot(x - previous.x, y - previous.y);
      const midpointX = (x + previous.x) / 2;
      const midpointY = (y + previous.y) / 2;
      if (midpointY <= worldHeight * upperRoadFraction) north += distance;
      if (midpointX <= westRoadBoundary) west += distance;
      if (
        midpointX >= centralRoadLeft &&
        midpointX <= centralRoadRight &&
        midpointY >= centralRoadTop &&
        midpointY <= centralRoadBottom
      ) {
        center += distance;
      }
    }
  }
  const regions: TrafficRegion[] = [];
  if (north >= minimumRegionalDistance) regions.push("north");
  if (west >= minimumRegionalDistance) regions.push("west");
  if (center >= minimumRegionalDistance) regions.push("center");
  return regions;
}

function closeToRoad(points: readonly Point[], parking: Point): boolean {
  return points.some((end, index) => {
    if (index === 0) return false;
    const start = points[index - 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return false;
    const along =
      ((parking.x - start.x) * dx + (parking.y - start.y) * dy) / lengthSquared;
    const t = Math.max(0, Math.min(1, along));
    return (
      Math.hypot(parking.x - start.x - t * dx, parking.y - start.y - t * dy) <
      parkingClearance
    );
  });
}

function extend(point: Point, from: Point): Point {
  const x = point.x - from.x;
  const y = point.y - from.y;
  const distance = Math.hypot(x, y);
  return {
    x: point.x + (x * extensionLength) / distance,
    y: point.y + (y * extensionLength) / distance,
  };
}

function extendBorderRoads(route: GraphRoute): Route {
  return {
    minutes: route.minutes,
    segments: route.segments.map((segment, index, segments) => {
      const { points, minutesAtPoints } = segment;
      if (index === 0) {
        return {
          ...segment,
          points: [extend(points[0], points[1]), ...points],
          minutesAtPoints: [0, ...minutesAtPoints],
        };
      }
      if (index === segments.length - 1) {
        const last = points.length - 1;
        return {
          ...segment,
          points: [...points, extend(points[last], points[last - 1])],
          minutesAtPoints: [...minutesAtPoints, minutesAtPoints[last]],
        };
      }
      return segment;
    }),
  };
}

function hasTightTurnaround({ segments }: DrivingRoute): boolean {
  const maximumTurnCosine = Math.cos((140 * Math.PI) / 180);
  return segments.some(({ maneuver, points }) => {
    if (!maneuver) return false;
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y,
      );
    }
    if (length >= 22) return false;
    const first = points[0];
    const second = points[1];
    const last = points[points.length - 1];
    const previous = points[points.length - 2];
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const ex = last.x - previous.x;
    const ey = last.y - previous.y;
    return (
      dx * ex + dy * ey <
      maximumTurnCosine * Math.hypot(dx, dy) * Math.hypot(ex, ey)
    );
  });
}

export function createTrafficRoutes(
  graph: RoadGraph,
  worldHeight: number,
  turnZones?: Parameters<typeof roundIntersections>[2],
  reservedParkings: readonly Parking[] = [],
): TrafficRoute[] {
  const parkingPoints = reservedParkings.map((parking) =>
    graph.pointAt(parking),
  );
  const excluded = new Set(
    graph.roads
      .filter(({ points }) =>
        parkingPoints.some((parking) => closeToRoad(points, parking)),
      )
      .map(({ from }) => from.edgeId),
  );
  const routes: TrafficRoute[] = [];
  const frequency = new Map<string, number>();
  const sequences = new Set<string>();
  let southRoute: GraphRoute | undefined;

  function addRoute(route: GraphRoute) {
    const roadIds = route.segments.map(({ from }) => from.edgeId);
    const key = roadIds.join(",");
    if (sequences.has(key)) return;
    sequences.add(key);
    for (const id of roadIds) frequency.set(id, (frequency.get(id) ?? 0) + 1);
    if (roadIds.includes(southDirectRoad)) southRoute ??= route;
    const driving = roundIntersections(
      applyArterialLanes(extendBorderRoads(route), worldHeight),
      worldHeight,
      turnZones,
    );
    // NPCs should continue through a junction instead of reversing in a car-length.
    if (!hasTightTurnaround(driving))
      routes.push({
        ...driving,
        roadIds,
        regions: regionsAlong(route, worldHeight),
      });
  }

  for (const preferCoverage of [false, true]) {
    for (let offset = 1; offset < trafficPortals.length; offset++) {
      for (const [index, entrance] of trafficPortals.entries()) {
        const exit = trafficPortals[(index + offset) % trafficPortals.length];
        const route = graph.findRoute(
          entrance,
          exit,
          ({ from, kind }, minutes) => {
            if (excluded.has(from.edgeId)) return Infinity;
            if (!preferCoverage)
              return kind === "arterial" ? minutes : Infinity;
            // Favor quieter roads on alternate routes without sending cars through dead ends.
            const reuse = Math.min(
              6,
              1 + Math.sqrt(frequency.get(from.edgeId) ?? 0),
            );
            return minutes * reuse * (kind === "local" ? 1.65 : 1);
          },
        );
        if (!route || route.segments.length < 3) continue;
        addRoute(route);
      }
    }
  }

  if (southRoute && southPavilionRoads.every((id) => !excluded.has(id))) {
    const roads = new Set(southRoute.segments.map(({ from }) => from.edgeId));
    roads.delete(southDirectRoad);
    for (const id of southPavilionRoads) roads.add(id);
    for (const [from, to] of [
      [southRoute.from, southRoute.to],
      [southRoute.to, southRoute.from],
    ]) {
      const alternate = graph.findRoute(from, to, (segment, minutes) =>
        roads.has(segment.from.edgeId) ? minutes : Infinity,
      );
      if (alternate) addRoute(alternate);
    }
  }
  return routes;
}
