import { entered, initialize } from "./systems/Campaign.js";

export default {
  onStart() {
    initialize();
    audio.volume = storage.load("volume", 0.75);
  },
  onSceneStart() { entered(); }
};
