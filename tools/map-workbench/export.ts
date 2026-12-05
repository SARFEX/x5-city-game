import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  getMapSources,
  getOverrideDirectory,
  listPatches,
  type MapPatch,
  mapGeometry,
} from "./store.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const masterSize = `${mapGeometry.width}x${mapGeometry.height}!`;
const gameSize = "1882x3340!";
const patchesPerCommand = 24;

function render(args: string[]) {
  execFileSync("magick", args, { stdio: "inherit", windowsHide: true });
}

function verifySource(file: string, requiresAlpha = false) {
  const info = execFileSync(
    "magick",
    ["identify", "-ping", "-format", "%w %h %[channels]\n", file],
    { encoding: "utf8", windowsHide: true },
  ).trim();
  const fields = /^(\d+) (\d+) (\w+)$/.exec(info);
  if (
    !fields ||
    Number(fields[1]) * mapGeometry.height !==
      Number(fields[2]) * mapGeometry.width
  ) {
    throw new Error(
      `Нужен один кадр полной карты с пропорциями 941×1670. Проверьте ${file}`,
    );
  }
  if (requiresAlpha && !fields[3].endsWith("a")) {
    throw new Error(
      `В ${file} нет альфа-канала. Для чёрно-белой маски укажите --alpha.`,
    );
  }
}

function compose(
  input: string,
  preparation: string[],
  patches: MapPatch[],
  output: string,
) {
  // Bound process argument length when the map has many saved patches.
  for (
    let first = 0;
    first < Math.max(patches.length, 1);
    first += patchesPerCommand
  ) {
    const steps = patches
      .slice(first, first + patchesPerCommand)
      .flatMap(({ file, rect }) => [
        "(",
        file,
        "-alpha",
        "off",
        ")",
        "-geometry",
        `+${rect.x}+${rect.y}`,
        "-compose",
        "Over",
        "-composite",
        "+geometry",
      ]);
    const source =
      first === 0
        ? [input, ...preparation, "-resize", masterSize, "-depth", "8"]
        : [output];
    render([...source, ...steps, "+repage", output]);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      map: { type: "string" },
      overlay: { type: "string" },
      alpha: { type: "string" },
      out: { type: "string" },
    },
  });
  if (values.overlay && values.alpha)
    throw new Error("Укажите RGBA-перекрытие или чёрно-белую маску.");

  const sources = await getMapSources(root);
  const mapInput = values.map ? resolve(values.map) : sources.map;
  const maskInput = resolve(values.alpha ?? values.overlay ?? sources.mask);
  verifySource(mapInput);
  verifySource(maskInput, !values.alpha);
  const patches = await listPatches(getOverrideDirectory(root));
  const buildRoot = resolve(
    values.out ?? join(root, ".city-map-work/map-builds"),
  );
  await mkdir(buildRoot, { recursive: true });
  const output = await mkdtemp(join(buildRoot, "build-"));
  const master = join(output, "map-master.png");
  const alpha = join(output, "mask-master.png");

  compose(
    mapInput,
    ["+repage", "-alpha", "off", "-colorspace", "sRGB", "-filter", "Lanczos"],
    patches.filter(({ layer }) => layer === "map"),
    master,
  );
  compose(
    maskInput,
    [
      "+repage",
      ...(values.alpha
        ? ["-alpha", "off", "-colorspace", "Gray"]
        : ["-alpha", "extract"]),
      "-filter",
      "Triangle",
    ],
    patches.filter(({ layer }) => layer === "mask"),
    alpha,
  );
  render([
    master,
    alpha,
    "-compose",
    "CopyAlpha",
    "-composite",
    join(output, "overlay-master.png"),
  ]);
  render([
    master,
    "-strip",
    "-filter",
    "Lanczos",
    "-resize",
    gameSize,
    "-define",
    "webp:method=6",
    "-define",
    "webp:use-sharp-yuv=true",
    "-quality",
    "90",
    join(output, "map-hd.webp"),
  ]);
  render([
    "-size",
    gameSize.slice(0, -1),
    "xc:white",
    "(",
    alpha,
    "-filter",
    "Triangle",
    "-resize",
    gameSize,
    ")",
    "-compose",
    "CopyAlpha",
    "-composite",
    "-depth",
    "8",
    "-define",
    "png:color-type=4",
    join(output, "map-hd-occlusion.png"),
  ]);

  await writeFile(
    join(output, "build.json"),
    `${JSON.stringify({ mapInput, maskInput, patches: patches.map(({ id }) => id) }, null, 2)}\n`,
  );
  console.log(
    `Применено ручных правок — ${patches.length}. Готовые файлы в ${output}`,
  );
}

await main();
