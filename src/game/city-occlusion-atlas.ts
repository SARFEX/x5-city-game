import type Phaser from "phaser";
import type { OcclusionPlan } from "./city-occlusion";

export interface OcclusionFrame {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  groundY: number;
}

type Band = OcclusionPlan["bands"][number];

interface Placement {
  band: Band;
  left: number;
  top: number;
}

interface Page {
  width: number;
  height: number;
  parts: Placement[];
}

const pageLimit = 2048;
const gutter = 1;

function packBands(bands: OcclusionPlan["bands"]): Page[] | null {
  const pages: Page[] = [];
  let page: Page = { width: 0, height: 0, parts: [] };
  let left = 0;
  let top = 0;
  for (const band of [...bands].sort((a, b) => b.height - a.height)) {
    const width = band.width + 2 * gutter;
    const height = band.height + 2 * gutter;
    if (width > pageLimit || height > pageLimit) return null;

    if (left + width > pageLimit) {
      left = 0;
      top = page.height;
    }
    if (top + height > pageLimit) {
      pages.push(page);
      page = { width: 0, height: 0, parts: [] };
      left = 0;
      top = 0;
    }

    page.parts.push({ band, left: left + gutter, top: top + gutter });
    left += width;
    page.width = Math.max(page.width, left);
    page.height = Math.max(page.height, top + height);
  }
  if (page.parts.length) pages.push(page);
  return pages;
}

function paintPage(
  page: Page,
  map: HTMLImageElement,
  mask: ImageData,
  pixels: OcclusionPlan["pixels"],
): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;

  for (const { band, left, top } of page.parts) {
    const { x, y, width, height } = band;
    context.drawImage(map, x, y, width, height, left, top, width, height);
  }

  const image = context.getImageData(0, 0, page.width, page.height);
  for (const { band, left, top } of page.parts) {
    for (let row = 0; row < band.height; row++) {
      const source = (band.y + row) * mask.width + band.x;
      const target = (top + row) * page.width + left;
      for (let col = 0; col < band.width; col++) {
        const pixel = source + col;
        image.data[4 * (target + col) + 3] =
          pixels[pixel] === band.id ? mask.data[4 * pixel + 3] : 0;
      }
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export function createOcclusionAtlas(
  textures: Phaser.Textures.TextureManager,
  key: string,
  map: HTMLImageElement,
  mask: ImageData,
  plan: OcclusionPlan,
): readonly OcclusionFrame[] | null {
  const pages = packBands(plan.bands);
  if (!pages) return null;
  if (!pages.length) return [];

  const sources: HTMLCanvasElement[] = [];
  for (const page of pages) {
    const canvas = paintPage(page, map, mask, plan.pixels);
    if (!canvas) return null;
    sources.push(canvas);
  }
  const texture = textures.create(key, sources);
  if (!texture) return null;

  const frames: OcclusionFrame[] = [];
  for (const [sourceIndex, page] of pages.entries()) {
    for (const { band, left, top } of page.parts) {
      const { id, x, y, width, height, groundY } = band;
      const name = String(id);
      texture.add(name, sourceIndex, left, top, width, height);
      frames.push({ name, x, y, width, height, groundY });
    }
  }
  return frames;
}
