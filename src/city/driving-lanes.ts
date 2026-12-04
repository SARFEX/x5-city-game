import type { Point, RoadSegment, Route } from "./navigation";

const mergeDistance = 24;
const minimumTurnCosine = Math.cos(Math.PI / 3);

function tangent(from: Point, to: Point): Point | undefined {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = Math.hypot(x, y);
  if (length === 0) return undefined;
  return { x: x / length, y: y / length };
}

function canShareLane(before: RoadSegment, after: RoadSegment): boolean {
  if (
    before.kind !== "arterial" ||
    after.kind !== "arterial" ||
    before.points.length < 2 ||
    after.points.length < 2
  ) {
    return false;
  }
  const incoming = tangent(
    before.points[before.points.length - 2],
    before.points[before.points.length - 1],
  );
  const outgoing = tangent(after.points[0], after.points[1]);
  return Boolean(
    incoming &&
      outgoing &&
      incoming.x * outgoing.x + incoming.y * outgoing.y >= minimumTurnCosine,
  );
}

function distancesAlong(points: readonly Point[]): number[] {
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    distances.push(
      distances[i - 1] +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        ),
    );
  }
  return distances;
}

export function applyArterialLanes(route: Route, worldHeight: number): Route {
  const joins = route.segments
    .slice(1)
    .map((next, index) => canShareLane(route.segments[index], next));
  const distances = route.segments.map((segment) =>
    distancesAlong(segment.points),
  );
  const lengths = distances.map((values) => values[values.length - 1]);
  const beforeSegment = Array<number>(lengths.length).fill(0);
  const afterSegment = Array<number>(lengths.length).fill(0);
  for (let i = 0; i < joins.length; i++) {
    if (joins[i]) beforeSegment[i + 1] = beforeSegment[i] + lengths[i];
  }
  for (let i = joins.length - 1; i >= 0; i--) {
    if (joins[i]) afterSegment[i] = afterSegment[i + 1] + lengths[i + 1];
  }

  const segments = route.segments.map((segment, index) => {
    const { points } = segment;
    if (segment.kind !== "arterial" || points.length < 2) return segment;

    const before = joins[index - 1]
      ? route.segments[index - 1].points.at(-2)
      : undefined;
    const after = joins[index]
      ? route.segments[index + 1].points[1]
      : undefined;

    return {
      kind: segment.kind,
      points: points.map((point, i) => {
        const distance = distances[index][i];
        const fromStart = beforeSegment[index] + distance;
        const toEnd = afterSegment[index] + (lengths[index] - distance);
        const blend = Math.min(fromStart, toEnd, mergeDistance) / mergeDistance;
        if (blend === 0) return point;

        const direction = tangent(
          points[i - 1] ?? before ?? point,
          points[i + 1] ?? after ?? point,
        );
        if (!direction) return point;

        const depth = Math.max(0, Math.min(1, point.y / worldHeight));
        const offset = (4 + 6 * depth) * blend * blend * (3 - 2 * blend);
        // The y axis points down, so this is the right normal in travel order.
        return {
          x: point.x - direction.y * offset,
          y: point.y + direction.x * offset,
        };
      }),
    };
  });

  return { minutes: route.minutes, segments };
}
