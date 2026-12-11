import { MapSchema, Schema, type } from "@colyseus/schema";

export class PlayerState extends Schema {
  @type("string") name = "";
  @type("string") color = "#ff8c1a";
  @type("number") x = 0;
  @type("number") y = 0;
  @type("number") z = 0;
  @type("number") ry = 0;
  @type("string") mode = "walk";
}

export class ZoneState extends Schema {
  @type("string") zone = "";
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
}
