import type { DrivingSegment } from "../city/intersections";
import type { Point } from "../city/navigation";

interface MotionStep {
  segment: DrivingSegment;
  from: Point;
  to: Point;
  end: number;
  duration: number;
}

export const brakingDuration = 0.2;

export function brakingTravelTime(elapsed: number): number {
  const progress = Math.min(elapsed / brakingDuration, 1);
  // Integrate speed as it falls linearly from full speed to zero.
  return (brakingDuration / 2) * progress * (2 - progress);
}

export function nearestCarFrame(
  frames: readonly { screenAngle: number }[],
  angle: number,
): number {
  const distance = (heading: number) =>
    Math.abs(((angle - heading + 540) % 360) - 180);
  let best = 0;
  for (let i = 1; i < frames.length; i++) {
    if (distance(frames[i].screenAngle) < distance(frames[best].screenAngle)) {
      best = i;
    }
  }
  return best;
}

function bend(from: Point, corner: Point, to: Point): number {
  const first = Math.atan2(corner.y - from.y, corner.x - from.x);
  const second = Math.atan2(to.y - corner.y, to.x - corner.x);
  return Math.abs(
    Math.atan2(Math.sin(second - first), Math.cos(second - first)),
  );
}

function travelSpeed({ kind, maneuver }: DrivingSegment): number {
  if (maneuver) return kind === "arterial" ? 55 : 44;
  return kind === "arterial" ? 110 : 73;
}

export function createMotion(segments: readonly DrivingSegment[]) {
  const steps: MotionStep[] = [];
  let total = 0;

  for (const [index, segment] of segments.entries()) {
    const points = segment.points;
    const previousSegment = segments[index - 1];
    const followingSegment = segments[index + 1];
    const previous = previousSegment?.points.at(-2);
    const following = followingSegment?.points[1];
    const entryBend = previous ? bend(previous, points[0], points[1]) : 0;
    const exitBend = following
      ? bend(points[points.length - 2], points[points.length - 1], following)
      : 0;
    const speed = travelSpeed(segment);
    const entrySlowdown = previousSegment?.maneuver
      ? speed / travelSpeed(previousSegment) - 1
      : entryBend / Math.PI;
    const exitSlowdown = followingSegment?.maneuver
      ? speed / travelSpeed(followingSegment) - 1
      : exitBend / Math.PI;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length === 0) continue;
      const slowdown =
        entrySlowdown * Math.max(0, 1 - (i - 1) / 4) +
        exitSlowdown * Math.max(0, 1 - (points.length - 1 - i) / 4);
      const duration = (length / speed) * (1 + slowdown);
      total += duration;
      steps.push({ segment, from, to, end: total, duration });
    }
  }

  if (steps.length === 0) return null;

  function stepAt(time: number): MotionStep {
    let start = 0;
    let end = steps.length - 1;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (time <= steps[middle].end) end = middle;
      else start = middle + 1;
    }
    return steps[start];
  }

  function positionAt(time: number): Point {
    if (time <= 0) return steps[0].from;
    if (time >= total) return steps[steps.length - 1].to;
    const step = stepAt(time);
    const progress = (time - step.end + step.duration) / step.duration;
    return {
      x: step.from.x + (step.to.x - step.from.x) * progress,
      y: step.from.y + (step.to.y - step.from.y) * progress,
    };
  }

  return {
    duration: total,
    segmentAt(time: number) {
      return stepAt(time).segment;
    },
    poseAt(time: number) {
      const before = positionAt(time - 0.14);
      const after = positionAt(time + 0.14);
      return {
        position: positionAt(time),
        angle:
          (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI,
      };
    },
  };
}
