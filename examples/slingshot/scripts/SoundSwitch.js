export default class SoundSwitch extends Text {
  onCreate() {
    audio.muted = storage.load("muted", false);
    this.refresh();
  }

  onClick() {
    audio.muted = !audio.muted;
    storage.save("muted", audio.muted);
    this.refresh();
  }

  refresh() {
    this.text = audio.muted ? "Звук: выкл." : "Звук: вкл.";
  }
}
