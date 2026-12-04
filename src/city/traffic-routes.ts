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

export function createTrafficRoutes(
  graph: RoadGraph,
  worldHeight: number,
  turnZones?: Parameters<typeof roundIntersections>[2],
): DrivingRoute[] {
  const routes: DrivingRoute[] = [];
  for (const entrance of trafficPortals) {
    for (const exit of trafficPortals) {
      if (entrance === exit) continue;
      const route = graph.findRoute(entrance, exit);
      // Avoid doubling back at the edge and taking shortcuts through courtyards.
      if (
        !route ||
        route.segments.length < 3 ||
        route.segments.some(({ kind }) => kind !== "arterial")
      ) {
        continue;
      }
      routes.push(
        roundIntersections(
          applyArterialLanes(extendBorderRoads(route), worldHeight),
          worldHeight,
          turnZones,
        ),
      );
    }
  }
  return routes;
}
