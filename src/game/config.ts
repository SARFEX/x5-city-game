import Phaser from "phaser";

const maxDevicePixelRatio = 3;
const maxCanvasPixels = 3_000_000;
const maxCanvasSide = 4096;

function renderSize(parent: HTMLElement) {
  const width = Math.max(1, parent.clientWidth);
  const height = Math.max(1, parent.clientHeight);
  const density = Math.min(
    window.devicePixelRatio || 1,
    maxDevicePixelRatio,
    Math.sqrt(maxCanvasPixels / (width * height)),
    maxCanvasSide / Math.max(width, height),
  );
  return {
    width: Math.max(1, Math.floor(width * density)),
    height: Math.max(1, Math.floor(height * density)),
  };
}

export function createGameConfig(
  parent: HTMLElement,
  scene: Phaser.Scene,
): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    backgroundColor: "#172a27",
    audio: { noAudio: true },
    input: { activePointers: 2 },
    scale: {
      parent,
      mode: Phaser.Scale.NONE,
      ...renderSize(parent),
    },
    callbacks: {
      postBoot(game) {
        // CSS fills the viewport while Phaser manages a denser drawing buffer.
        const resize = () => {
          const { width, height } = renderSize(parent);
          if (width !== game.scale.width || height !== game.scale.height) {
            game.scale.resize(width, height);
          }
        };
        const observer = new ResizeObserver(resize);
        observer.observe(parent);
        window.addEventListener("resize", resize);
        game.events.once(Phaser.Core.Events.DESTROY, () => {
          observer.disconnect();
          window.removeEventListener("resize", resize);
        });
        resize();
      },
    },
    scene,
  };
}
