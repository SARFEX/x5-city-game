export interface Point {
  x: number;
  y: number;
}

export interface Parking {
  edgeId: string;
  t: number;
}

export type RoadKind = "arterial" | "local";

export interface RoadSegment {
  kind: RoadKind;
  points: readonly Point[];
  // Elapsed graph minutes at each point, measured from the start of this segment.
  minutesAtPoints?: readonly number[];
}

export interface Route {
  segments: readonly RoadSegment[];
  minutes: number;
}

export interface GraphRoadSegment extends RoadSegment {
  from: Parking;
  to: Parking;
  minutesAtPoints: readonly number[];
}

export interface GraphRoute extends Route {
  from: Parking;
  to: Parking;
  segments: readonly GraphRoadSegment[];
}

type RoadWeight = (segment: GraphRoadSegment, minutes: number) => number;

export interface RoadGraph {
  roads: readonly GraphRoadSegment[];
  pointAt(parking: Parking): Point;
  parkingAt(route: GraphRoute, spent: number): Parking;
  findRoute(from: Parking, to: Parking, weight?: RoadWeight): GraphRoute | null;
}

type Curve = readonly [Point, Point, Point, Point];
type Junction = string | symbol;

interface RoadEdge {
  a: string;
  b: string;
  bidirectional: boolean;
  curve: Curve;
  segment: GraphRoadSegment;
}

interface Cut {
  junction: Junction;
  t: number;
}

interface Connection {
  from: Junction;
  to: Junction;
  segment: GraphRoadSegment;
  reversed: boolean;
  minutes: number;
  weight: number;
}

const pixelsPerMinute: Record<RoadKind, number> = { arterial: 80, local: 40 };
const sampleSpacing = 4;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readControlPoint(value: unknown): Point {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !isFiniteNumber(value[0]) ||
    !isFiniteNumber(value[1])
  ) {
    throw new TypeError("Invalid road control point");
  }
  return { x: value[0], y: value[1] };
}

function pointOnCurve([a, c1, c2, b]: Curve, t: number): Point {
  const u = 1 - t;
  const w0 = u ** 3;
  const w1 = 3 * u ** 2 * t;
  const w2 = 3 * u * t ** 2;
  const w3 = t ** 3;
  return {
    x: w0 * a.x + w1 * c1.x + w2 * c2.x + w3 * b.x,
    y: w0 * a.y + w1 * c1.y + w2 * c2.y + w3 * b.y,
  };
}

function pathLength(points: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].y - points[i - 1].y,
    );
  }
  return length;
}

function minutesAt(segment: GraphRoadSegment, t: number): number {
  const { minutesAtPoints } = segment;
  const at = t * (minutesAtPoints.length - 1);
  const before = Math.floor(at);
  const start = minutesAtPoints[before];
  const end = minutesAtPoints[Math.ceil(at)];
  return start + (end - start) * (at - before);
}

function parameterAt(
  minutesAtPoints: readonly number[],
  target: number,
): number {
  const next = minutesAtPoints.findIndex((minutes) => minutes >= target);
  if (next === 0) return 0;
  if (next === -1) return 1;

  const before = minutesAtPoints[next - 1];
  const after = minutesAtPoints[next];
  const progress = (target - before) / (after - before);
  return (next - 1 + progress) / (minutesAtPoints.length - 1);
}

function sliceSegment(
  edge: RoadEdge,
  start: number,
  end: number,
): GraphRoadSegment {
  const points = [pointOnCurve(edge.curve, start)];
  const minutesAtPoints = [0];
  const { points: samples, from, to } = edge.segment;
  const startMinutes = minutesAt(edge.segment, start);
  for (let i = 1; i < samples.length - 1; i++) {
    const t = i / (samples.length - 1);
    if (t > start && t < end) {
      points.push(samples[i]);
      minutesAtPoints.push(edge.segment.minutesAtPoints[i] - startMinutes);
    }
  }
  points.push(pointOnCurve(edge.curve, end));
  minutesAtPoints.push(minutesAt(edge.segment, end) - startMinutes);
  return {
    ...edge.segment,
    from: { ...from, t: start },
    to: { ...to, t: end },
    points,
    minutesAtPoints,
  };
}

function parkingCut(edge: RoadEdge, { t, edgeId }: Parking): Cut {
  if (!Number.isFinite(t) || t < 0 || t > 1) {
    throw new RangeError(`Parking parameter for ${edgeId} must be in [0, 1]`);
  }
  if (t === 0) return { junction: edge.a, t };
  if (t === 1) return { junction: edge.b, t };
  return { junction: Symbol(edgeId), t };
}

function shortestRoute(
  connections: ReadonlyMap<Junction, readonly Connection[]>,
  start: Junction,
  destination: Junction,
  useRoadWeights: boolean,
): Pick<GraphRoute, "minutes" | "segments"> | null {
  const pending = new Map<Junction, number>([[start, 0]]);
  const settled = new Set<Junction>();
  const previous = new Map<Junction, Connection>();

  while (pending.size) {
    let junction = start;
    let minutes = Number.POSITIVE_INFINITY;
    for (const [candidate, cost] of pending) {
      if (cost < minutes) {
        junction = candidate;
        minutes = cost;
      }
    }

    if (junction === destination) {
      const segments: GraphRoadSegment[] = [];
      for (
        let step = previous.get(destination);
        step;
        step = previous.get(step.from)
      ) {
        segments.push(
          step.reversed
            ? {
                ...step.segment,
                from: step.segment.to,
                to: step.segment.from,
                points: [...step.segment.points].reverse(),
                minutesAtPoints: step.segment.minutesAtPoints
                  .map((minutes) => step.minutes - minutes)
                  .reverse(),
              }
            : step.segment,
        );
      }
      segments.reverse();
      const duration = useRoadWeights
        ? segments.reduce(
            (sum, segment) => sum + (segment.minutesAtPoints.at(-1) ?? 0),
            0,
          )
        : minutes;
      return { minutes: duration, segments };
    }

    pending.delete(junction);
    settled.add(junction);
    for (const connection of connections.get(junction) ?? []) {
      const cost = minutes + connection.weight;
      if (
        settled.has(connection.to) ||
        cost >= (pending.get(connection.to) ?? Number.POSITIVE_INFINITY)
      ) {
        continue;
      }
      pending.set(connection.to, cost);
      previous.set(connection.to, connection);
    }
  }

  return null;
}

export function createRoadGraph(data: unknown): RoadGraph {
  if (
    !isRecord(data) ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges)
  ) {
    throw new TypeError("Invalid road network");
  }

  const nodes = new Map<string, Point>();
  for (const node of data.nodes) {
    if (
      !isRecord(node) ||
      typeof node.id !== "string" ||
      nodes.has(node.id) ||
      !isFiniteNumber(node.x) ||
      !isFiniteNumber(node.y)
    ) {
      throw new TypeError("Invalid road network node");
    }
    nodes.set(node.id, { x: node.x, y: node.y });
  }

  const edges = new Map<string, RoadEdge>();
  for (const edge of data.edges) {
    if (
      !isRecord(edge) ||
      typeof edge.id !== "string" ||
      edges.has(edge.id) ||
      typeof edge.a !== "string" ||
      typeof edge.b !== "string" ||
      typeof edge.bidirectional !== "boolean" ||
      (edge.kind !== "arterial" && edge.kind !== "local")
    ) {
      throw new TypeError("Invalid road network edge");
    }
    const a = nodes.get(edge.a);
    const b = nodes.get(edge.b);
    if (!a || !b) throw new TypeError(`Unknown junction for road ${edge.id}`);

    const curve: Curve = [
      a,
      readControlPoint(edge.c1),
      readControlPoint(edge.c2),
      b,
    ];
    const intervals = Math.max(1, Math.ceil(pathLength(curve) / sampleSpacing));
    const points = Array.from({ length: intervals + 1 }, (_, i) =>
      pointOnCurve(curve, i / intervals),
    );
    const speed = pixelsPerMinute[edge.kind];
    let length = 0;
    const minutesAtPoints = points.map((point, index) => {
      if (index > 0) {
        const previous = points[index - 1];
        length += Math.hypot(point.x - previous.x, point.y - previous.y);
      }
      return length / speed;
    });
    edges.set(edge.id, {
      a: edge.a,
      b: edge.b,
      bidirectional: edge.bidirectional,
      curve,
      segment: {
        kind: edge.kind,
        points,
        minutesAtPoints,
        from: { edgeId: edge.id, t: 0 },
        to: { edgeId: edge.id, t: 1 },
      },
    });
  }

  function getEdge(edgeId: string): RoadEdge {
    const edge = edges.get(edgeId);
    if (!edge) throw new RangeError(`Unknown road ${edgeId}`);
    return edge;
  }

  return {
    roads: Array.from(edges.values(), (edge) => edge.segment),
    pointAt(parking) {
      const edge = getEdge(parking.edgeId);
      return pointOnCurve(edge.curve, parkingCut(edge, parking).t);
    },
    parkingAt(route, spent) {
      if (spent <= 0) return route.from;
      if (spent >= route.minutes) return route.to;

      let elapsed = 0;
      for (const segment of route.segments) {
        const duration =
          segment.minutesAtPoints[segment.minutesAtPoints.length - 1];
        const end = elapsed + duration;
        if (spent === end) return segment.to;
        if (spent < end) {
          const edgeId = segment.from.edgeId;
          const edge = getEdge(edgeId).segment;
          const direction = Math.sign(segment.to.t - segment.from.t);
          const target =
            minutesAt(edge, segment.from.t) + direction * (spent - elapsed);
          const parameter = parameterAt(edge.minutesAtPoints, target);
          const low = Math.min(segment.from.t, segment.to.t);
          const high = Math.max(segment.from.t, segment.to.t);
          const t = Math.max(low, Math.min(high, parameter));
          return { edgeId, t };
        }
        elapsed = end;
      }
      return route.to;
    },
    findRoute(from, to, weight) {
      const fromEdge = getEdge(from.edgeId);
      const toEdge = getEdge(to.edgeId);
      const start = parkingCut(fromEdge, from);
      const destination = parkingCut(toEdge, to);
      if (
        start.junction === destination.junction ||
        (fromEdge === toEdge && from.t === to.t)
      ) {
        return { from, to, segments: [], minutes: 0 };
      }

      const connections = new Map<Junction, Connection[]>();
      function connect(connection: Connection) {
        const outgoing = connections.get(connection.from);
        if (outgoing) outgoing.push(connection);
        else connections.set(connection.from, [connection]);
      }

      for (const edge of edges.values()) {
        const cuts: Cut[] = [{ junction: edge.a, t: 0 }];
        if (edge === fromEdge && typeof start.junction === "symbol")
          cuts.push(start);
        if (edge === toEdge && typeof destination.junction === "symbol")
          cuts.push(destination);
        cuts.push({ junction: edge.b, t: 1 });
        cuts.sort((a, b) => a.t - b.t);

        for (let i = 1; i < cuts.length; i++) {
          const a = cuts[i - 1];
          const b = cuts[i];
          const wholeEdge = a.t === 0 && b.t === 1;
          const segment = wholeEdge
            ? edge.segment
            : sliceSegment(edge, a.t, b.t);
          const minutes = segment.minutesAtPoints[segment.points.length - 1];
          const routeWeight = weight?.(segment, minutes) ?? minutes;

          connect({
            from: a.junction,
            to: b.junction,
            segment,
            minutes,
            weight: routeWeight,
            reversed: false,
          });
          if (edge.bidirectional) {
            connect({
              from: b.junction,
              to: a.junction,
              segment,
              minutes,
              weight: routeWeight,
              reversed: true,
            });
          }
        }
      }

      const route = shortestRoute(
        connections,
        start.junction,
        destination.junction,
        Boolean(weight),
      );
      return route && { from, to, ...route };
    },
  };
}
