import Phaser from "phaser";
import { createGameConfig } from "./game/config";
import "./style.css";

const parent = document.getElementById("game");
const status = document.querySelector<HTMLOutputElement>("#scene-status");

if (!parent || !status) {
  throw new Error("Game container or scene status is missing");
}

new Phaser.Game(
  createGameConfig(parent, (taps) => {
    status.value = taps === 0 ? "Коснитесь круга." : `Касания: ${taps}`;
  }),
);
