import Phaser from "phaser";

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
      mode: Phaser.Scale.RESIZE,
      width: "100%",
      height: "100%",
    },
    scene,
  };
}
