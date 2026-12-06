import type { DrivingRoute, DrivingSegment } from "./intersections";
import type { Point } from "./navigation";

const mergeDistance = 24;

/** Trim the visible trajectory on the same cost scale as the route clock. */
export function endAtRouteMinute(
  route: DrivingRoute,
  minutes: number,
): DrivingRoute {
  if (minutes <= 0) return { minutes: 0, segments: [] };
  if (minutes >= route.minutes) return route;

  const segments: DrivingSegment[] = [];
  let remaining = minutes;
  for (const segment of route.segments) {
    const samples = segment.minutesAtPoints;
    const cost = samples?.at(-1) ?? 0;
    if (!samples || cost <= remaining) {
      segments.push(segment);
      remaining -= cost;
      if (remaining === 0) break;
      continue;
    }

    const end = samples.findIndex((minute) => minute >= remaining);
    const from = segment.points[end - 1];
    const to = segment.points[end];
    const fraction =
      (remaining - samples[end - 1]) / (samples[end] - samples[end - 1]);
    segments.push({
      ...segment,
      points: [
        ...segment.points.slice(0, end),
        {
          x: from.x + (to.x - from.x) * fraction,
          y: from.y + (to.y - from.y) * fraction,
        },
      ],
      minutesAtPoints: [...samples.slice(0, end), remaining],
    });
    break;
  }
  return { segments, minutes };
}

export function startAtRoadPosition(
  route: DrivingRoute,
  position: Point,
  anchor: Point,
): DrivingRoute {
  const first = route.segments[0]?.points[0];
  if (!first) {
    if (Math.hypot(anchor.x - position.x, anchor.y - position.y) < 1e-6) {
      return route;
    }
    return {
      minutes: route.minutes,
      segments: [
        {
          kind: "local",
          points: [position, anchor],
          minutesAtPoints: [0, 0],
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
