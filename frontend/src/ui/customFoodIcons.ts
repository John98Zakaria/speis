import type { FoodIconName } from "./foodIcons.gen";

export type FoodTileIcon = FoodIconName | { image: string };

const images = new Map<string, string>([
  ["allioli", "allioli.png"],
  ["baguette", "baguette.png"],
  ["butter chicken", "butter-chicken.png"],
  ["buttergemüse", "buttergemuese.png"],
  ["chicken slices", "chicken-slices.png"],
  ["curry mango sauce", "curry-mango-sauce.png"],
  ["develey süß sauer soße", "develey-suess-sauer-sosse.png"],
  ["entrecote", "entrecote.png"],
  ["frozen chicken", "frozen-chicken.png"],
  ["gnocchi", "gnocchi.png"],
  ["hot chilli", "hot-chilli.png"],
  ["knoblauch", "knoblauch.png"],
  ["kürbis", "kuerbis.png"],
  ["mortadella", "mortadella.png"],
  ["nutella", "nutella.png"],
  ["rocket", "rocket.png"],
  ["rösti", "roesti.png"],
  ["spaghetti", "spaghetti.png"],
]);

export function customFoodIcon(name: string): FoodTileIcon | null {
  const file = images.get(name.trim().toLowerCase());
  return file ? { image: `/food-icons/${file}` } : null;
}
