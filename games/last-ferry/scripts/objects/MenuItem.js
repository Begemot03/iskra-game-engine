export default class MenuItem extends Text {
  onClick() { if (this.visible) emit("menuAction", this.name); }
}
