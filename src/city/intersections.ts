import type { Point, RoadSegment, Route } from "./navigation";

export interface DrivingSegment extends RoadSegment {
  maneuver?: true;
}

export interface DrivingRoute extends Route {
  segments: readonly DrivingSegment[];
}

export interface TurnZone {
  center: Point;
  maxSetback: number;
}

interface MeasuredRoad {
  segment: RoadSegment;
  distances: number[];
  length: number;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function measure(segment: RoadSegment): MeasuredRoad {
  const distances = [0];
  for (let i = 1; i < segment.points.length; i++) {
    distances.push(
      distances[i - 1] + distance(segment.points[i - 1], segment.points[i]),
    );
  }
  return { segment, distances, length: distances[distances.length - 1] };
}

function sample(road: MeasuredRoad, at: number) {
  const { points } = road.segment;
  const end = road.distances.findIndex((value, i) => i > 0 && value >= at);
  const a = points[end - 1];
  const b = points[end];
  const length = road.distances[end] - road.distances[end - 1];
  const ratio = (at - road.distances[end - 1]) / length;
  const minutes = road.segment.minutesAtPoints;
  return {
    point: { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio },
    heading: Math.atan2(b.y - a.y, b.x - a.x),
    minutes:
      minutes && minutes[end - 1] + (minutes[end] - minutes[end - 1]) * ratio,
  };
}

function turnAngle(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
}

function pointAt(from: Point, heading: number, length: number): Point {
  return {
    x: from.x + length * Math.cos(heading),
    y: from.y + length * Math.sin(heading),
  };
}

function pointToEdge(point: Point, from: Point, to: Point): number {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = x * x + y * y;
  if (length === 0) return distance(point, from);
  const t = Math.max(
    0,
    Math.min(1, ((point.x - from.x) * x + (point.y - from.y) * y) / length),
  );
  return Math.hypot(point.x - from.x - t * x, point.y - from.y - t * y);
}

function intermediatePoints(road: MeasuredRoad, from: number, to: number) {
  return road.segment.points.filter(
    (_, i) => road.distances[i] > from && road.distances[i] < to,
  );
}

function connector(
  incoming: MeasuredRoad,
  outgoing: MeasuredRoad,
  setback: number,
  clearance: number,
) {
  const from = incoming.length - setback;
  const start = sample(incoming, from);
  const end = sample(outgoing, setback);
  const span = distance(start.point, end.point);
  if (span < 3) return undefined;

  // Use the cubic handle ratio for a circular turn at the measured heading change.
  const angle = turnAngle(start.heading, end.heading);
  const handle = Math.min(
    setback * 0.85,
    (span * 2) / (3 * (1 + Math.cos(angle / 2))),
  );
  const a = start.point;
  const b = pointAt(a, start.heading, handle);
  const d = end.point;
  const c = pointAt(d, end.heading, -handle);
  const steps = Math.max(6, Math.ceil((span + 2 * handle) / 2));
  const points = [a];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    points.push({
      x:
        u ** 3 * a.x +
        3 * u ** 2 * t * b.x +
        3 * u * t ** 2 * c.x +
        t ** 3 * d.x,
      y:
        u ** 3 * a.y +
        3 * u ** 2 * t * b.y +
        3 * u * t ** 2 * c.y +
        t ** 3 * d.y,
    });
  }
  points.push(d);

  const original = [
    a,
    ...intermediatePoints(incoming, from, Number.POSITIVE_INFINITY),
    ...intermediatePoints(outgoing, 0, setback),
    d,
  ];
  const measured = measure({ kind: "local", points });
  if (
    !points.every((point) =>
      original.some(
        (to, i) =>
          i > 0 && pointToEdge(point, original[i - 1], to) <= clearance,
      ),
    ) ||
    measured.length >= 2 * setback
  ) {
    return undefined;
  }

  const bothArterial =
    incoming.segment.kind === "arterial" &&
    outgoing.segment.kind === "arterial";
  const curve: DrivingSegment = {
    kind: bothArterial ? "arterial" : "local",
    maneuver: true,
    points,
  };
  const incomingTotal = incoming.segment.minutesAtPoints?.at(-1);
  if (incomingTotal !== undefined || end.minutes !== undefined) {
    const minutes =
      (incomingTotal ?? 0) - (start.minutes ?? 0) + (end.minutes ?? 0);
    curve.minutesAtPoints = measured.distances.map(
      (distance) => minutes * (distance / measured.length),
    );
  }
  return { curve, cut: setback, start, end };
}

function findTurn(
  incoming: MeasuredRoad,
  outgoing: MeasuredRoad,
  worldHeight: number,
  turnZones: readonly TurnZone[],
) {
  const available = Math.min(incoming.length, outgoing.length) * 0.44;
  if (available < 4) return undefined;
  const center = incoming.segment.points.at(-1);
  if (!center || distance(center, outgoing.segment.points[0]) > 0.01)
    return undefined;

  const approach = Math.min(9, available);
  const angle = turnAngle(
    sample(incoming, incoming.length - approach).heading,
    sample(outgoing, approach).heading,
  );
  if (angle < Math.PI / 8) return undefined;

  const arterialCount =
    Number(incoming.segment.kind === "arterial") +
    Number(outgoing.segment.kind === "arterial");
  const depth = 0.8 + 0.4 * Math.max(0, Math.min(1, center.y / worldHeight));
  const wideTurn =
    arterialCount === 2 &&
    angle > (Math.PI * 3) / 4 &&
    turnZones.find(({ center: zone }) => distance(center, zone) < 1);
  const setback = Math.min(
    available,
    wideTurn ? wideTurn.maxSetback : [13, 19, 26][arterialCount] * depth,
  );
  const clearance = wideTurn
    ? wideTurn.maxSetback * 0.4
    : [5, 8, 11][arterialCount] * depth;

  for (const scale of [1, 0.7, 0.5]) {
    const turn = connector(incoming, outgoing, setback * scale, clearance);
    if (turn) return turn;
  }
  return undefined;
}

export function roundIntersections(
  route: Route,
  worldHeight: number,
  turnZones: readonly TurnZone[] = [],
): DrivingRoute {
  const roads = route.segments.map(measure);
  const turns = roads
    .slice(1)
    .map((outgoing, index) =>
      findTurn(roads[index], outgoing, worldHeight, turnZones),
    );
  const segments: DrivingSegment[] = [];

  for (const [index, road] of roads.entries()) {
    const entry = turns[index - 1];
    const exit = turns[index];
    if (entry || exit) {
      const { points, minutesAtPoints } = road.segment;
      const from = entry?.cut ?? 0;
      const to = road.length - (exit?.cut ?? 0);
      const kept = road.distances
        .map((_, i) => i)
        .filter((i) => road.distances[i] > from && road.distances[i] < to);
      const startMinutes = entry?.end.minutes ?? 0;
      const endMinutes = exit?.start.minutes ?? minutesAtPoints?.at(-1);
      segments.push({
        ...road.segment,
        points: [
          entry?.end.point ?? points[0],
          ...kept.map((i) => points[i]),
          exit?.start.point ?? points[points.length - 1],
        ],
        minutesAtPoints:
          minutesAtPoints && endMinutes !== undefined
            ? [
                0,
                ...kept.map((i) => minutesAtPoints[i] - startMinutes),
                endMinutes - startMinutes,
              ]
            : undefined,
      });
    } else {
      segments.push(road.segment);
    }
    if (exit) segments.push(exit.curve);
  }

  return { minutes: route.minutes, segments };
}
