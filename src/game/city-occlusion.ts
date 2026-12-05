import type { CarFrame } from "../city/city-data";
import type { TurnZone } from "../city/intersections";
import type { Point, RoadSegment } from "../city/navigation";
import { vehicleScale } from "./city-traffic";

interface Size {
  width: number;
  height: number;
}

export interface OcclusionBand extends Size, Point {
  id: number;
  groundY: number;
}

export interface OcclusionPlan {
  pixels: Int16Array;
  bands: readonly OcclusionBand[];
}

const groundStep = 6;
const stripWidth = 128;

export function cityDepth(groundY: number, worldHeight: number) {
  return 2 + (0.9 * Math.max(0, Math.min(worldHeight, groundY))) / worldHeight;
}

function roadReach(
  roads: readonly RoadSegment[],
  wideTurns: readonly TurnZone[],
  world: Size,
  carHalfWidth: number,
) {
  const { width, height } = world;
  const stride = width + 1;
  const intervals = new Int16Array(stride * height);

  function stamp({ x, y }: Point, radius: number) {
    for (
      let row = Math.max(0, Math.ceil(y - radius));
      row < height && row <= y + radius;
      row++
    ) {
      const shoulder = Math.sqrt(radius ** 2 - (row - y) ** 2);
      const reach =
        shoulder + carHalfWidth * vehicleScale({ x, y: row }, height);
      const left = Math.max(0, Math.floor(x - reach));
      const right = Math.min(width, Math.ceil(x + reach) + 1);
      if (left >= right) continue;
      intervals[row * stride + left]++;
      intervals[row * stride + right]--;
    }
  }

  for (const { kind, points } of roads) {
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      const samples = Math.max(
        1,
        Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4),
      );
      for (let j = 0; j <= samples; j++) {
        const x = from.x + ((to.x - from.x) * j) / samples;
        const y = from.y + ((to.y - from.y) * j) / samples;
        // The graph is the centerline. Allow for lanes and rounded junctions.
        stamp({ x, y }, kind === "arterial" ? 8 + (8 * y) / height : 6);
      }
    }
  }
  for (const { center, maxSetback } of wideTurns)
    stamp(center, maxSetback * 0.5);

  // Store the nearest reachable road pivot at or above each row, for interval queries.
  const previous = new Int16Array(width * height);
  for (let y = 0; y < height; y++) {
    let active = 0;
    for (let x = 0; x < width; x++) {
      active += intervals[y * stride + x];
      const index = y * width + x;
      previous[index] = active > 0 ? y : y > 0 ? previous[index - width] : -1;
    }
  }
  return previous;
}

export function planOcclusion(
  { width, height, data }: ImageData,
  world: Size,
  roads: readonly RoadSegment[],
  wideTurns: readonly TurnZone[],
  frames: readonly CarFrame[],
): OcclusionPlan {
  const scaleX = width / world.width;
  const scaleY = height / world.height;
  const extentX = Math.max(
    ...frames.map(
      ({ width, pivotX, scale }) => Math.max(pivotX, width - pivotX) * scale,
    ),
  );
  const extentAbove = Math.max(
    ...frames.map(({ pivotY, scale }) => pivotY * scale),
  );
  const extentBelow = Math.max(
    ...frames.map(({ height, pivotY, scale }) => (height - pivotY) * scale),
  );
  const roadsBefore = roadReach(roads, wideTurns, world, extentX);
  const pixels = new Int16Array(width * height);
  const bands: OcclusionBand[] = [];
  const strips = Math.ceil(world.width / stripWidth);
  const byCell: (OcclusionBand | undefined)[] = [];
  const gap = Math.ceil(3 * scaleY);
  const minSilhouette = Math.ceil(3 * scaleY);
  const rowMin = new Int16Array(height);
  const rowMax = new Int16Array(height);
  const maxCarRise =
    extentAbove * vehicleScale({ x: 0, y: world.height }, world.height);
  for (let y = 0; y < height; y++) {
    const worldY = (y + 0.5) / scaleY;
    const scale = vehicleScale({ x: 0, y: worldY + maxCarRise }, world.height);
    rowMin[y] = Math.floor(worldY - extentBelow * scale);
    rowMax[y] = Math.min(
      world.height - 1,
      Math.ceil(worldY + extentAbove * scale),
    );
  }

  for (let x = 0; x < width; x++) {
    const worldX = Math.floor((x + 0.5) / scaleX);
    let top = 0;
    let bottom = -1;
    let lowerEdge = -1;
    // Infer a local ground line from the solid bottom of each vertical silhouette.
    // Short gaps in a crown share a depth, while separate rows of buildings do not.
    for (let y = 0; y <= height; y++) {
      const alpha = y === height ? 0 : data[(y * width + x) * 4 + 3];
      if (alpha >= 128 && (bottom < 0 || y - bottom <= gap)) {
        bottom = y;
        lowerEdge = y;
      } else if (bottom < 0) {
        if (alpha === 0) top = y + 1;
      } else if (y === height || y - bottom > gap) {
        if (bottom - top >= minSilhouette) {
          const groundY =
            Math.floor((bottom + 1) / scaleY / groundStep) * groundStep;
          const cell =
            (groundY / groundStep) * strips + Math.floor(worldX / stripWidth);
          for (let row = top; row <= lowerEdge; row++) {
            const index = row * width + x;
            if (data[index * 4 + 3] === 0) continue;
            const furthest = Math.min(rowMax[row], groundY - 1);
            if (
              furthest < 0 ||
              roadsBefore[furthest * world.width + worldX] <
                Math.max(0, rowMin[row])
            )
              continue;
            let band = byCell[cell];
            if (!band) {
              band = {
                id: bands.length + 1,
                x,
                y: row,
                width: 1,
                height: 1,
                groundY,
              };
              bands.push(band);
              byCell[cell] = band;
            }
            const right = x + 1;
            const end = Math.max(band.y + band.height, row + 1);
            band.y = Math.min(band.y, row);
            band.width = right - band.x;
            band.height = end - band.y;
            pixels[index] = band.id;
          }
        }
        top = alpha > 0 ? lowerEdge + 1 : y + 1;
        bottom = alpha >= 128 ? y : -1;
        lowerEdge = bottom;
      } else if (alpha > 0 && y === lowerEdge + 1) {
        lowerEdge = y;
      }
    }
  }

  return { pixels, bands };
}
