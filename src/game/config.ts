import Phaser from "phaser";
import { SmokeScene } from "./smoke-scene";

export function createGameConfig(
  parent: HTMLElement,
  reportTaps: (taps: number) => void,
): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    backgroundColor: "#141a24",
    audio: { noAudio: true },
    scale: {
      parent,
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: 360,
      height: 640,
    },
    scene: new SmokeScene(reportTaps),
  };
}
