import type { DrivingRoute } from "./intersections";
import type { Point } from "./navigation";

const mergeDistance = 24;

export function startAtRoadPosition(
  route: DrivingRoute,
  position: Point,
  anchor: { point: Point; edgeId: string },
): DrivingRoute {
  const first = route.segments[0]?.points[0];
  if (!first) {
    if (
      Math.hypot(anchor.point.x - position.x, anchor.point.y - position.y) <
      1e-6
    ) {
      return route;
    }
    return {
      minutes: route.minutes,
      segments: [
        {
          kind: "local",
          points: [position, anchor.point],
          sourceEdges: [anchor.edgeId],
        },
      ],
    };
  }

  const dx = position.x - first.x;
  const dy = position.y - first.y;
  if (dx === 0 && dy === 0) return route;

  let distance = 0;
  let previous = first;
  const total = route.segments.reduce(
    (length, segment) =>
      length +
      segment.points
        .slice(1)
        .reduce(
          (part, to, i) =>
            part +
            Math.hypot(to.x - segment.points[i].x, to.y - segment.points[i].y),
          0,
        ),
    0,
  );
  const transition = Math.min(mergeDistance, total);
  const segments = route.segments.map((segment) => ({
    ...segment,
    points: segment.points.map((point) => {
      distance += Math.hypot(point.x - previous.x, point.y - previous.y);
      previous = point;
      if (distance === 0) return position;
      if (distance >= transition - 1e-6) return point;
      const progress = distance / transition;
      const offset = 1 - progress * progress * (3 - 2 * progress);
      return { x: point.x + dx * offset, y: point.y + dy * offset };
    }),
  }));

  return { ...route, segments };
}
