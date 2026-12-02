import Phaser from "phaser";

const radius = 44;
const idleColor = 0x5eb6ff;
const activeColor = 0x7de3ad;

export class SmokeScene extends Phaser.Scene {
  constructor(private readonly reportTaps: (taps: number) => void) {
    super("smoke");
  }

  create(): void {
    const { width, height } = this.scale.gameSize;
    const circle = this.add.circle(width / 2, height / 2, radius, idleColor);
    circle.setInteractive(
      new Phaser.Geom.Circle(radius, radius, radius),
      Phaser.Geom.Circle.Contains,
    );

    let taps = 0;
    circle.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
      taps += 1;
      circle.setFillStyle(taps % 2 === 0 ? idleColor : activeColor);
      this.reportTaps(taps);
    });
    this.reportTaps(taps);
  }
}
