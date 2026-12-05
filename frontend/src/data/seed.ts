import {
  addDays,
  type Category,
  type DateKind,
  type FoodChoice,
  type Household,
  type IsoDate,
  type Level,
  type Location,
  type LocationKind,
  type Me,
  type Member,
  type ShoppingItem,
  type StockItem,
  type TileHue,
} from "../ui/model";

type FoodRow = [
  id: string,
  de: string,
  en: string,
  category: Category,
  tile: TileHue,
  location: LocationKind,
  shelfLife: Partial<Record<LocationKind, number>>,
  dateKind: DateKind,
  addCount: number,
];

// biome-ignore format: one food per row
const FOOD_ROWS: FoodRow[] = [
  ["milk", "Milch", "Milk", "dairy", "blue", "fridge", { fridge: 7, freezer: 90 }, "best_before", 41],
  ["cream", "Sahne", "Cream", "dairy", "cream", "fridge", { fridge: 7, freezer: 90 }, "use_by", 12],
  ["yogurt", "Joghurt", "Yogurt", "dairy", "lilac", "fridge", { fridge: 10 }, "use_by", 30],
  ["butter", "Butter", "Butter", "dairy", "butter", "fridge", { fridge: 21, freezer: 180 }, "best_before", 18],
  ["gouda", "Gouda", "Gouda", "dairy", "amber", "fridge", { fridge: 14 }, "best_before", 9],
  ["cream-cheese", "Frischkäse", "Cream cheese", "dairy", "cream", "fridge", { fridge: 14 }, "use_by", 8],
  ["eggs", "Eier", "Eggs", "dairy", "butter", "fridge", { fridge: 21 }, "best_before", 22],
  ["spinach", "Spinat", "Spinach", "vegetables", "green", "fridge", { fridge: 4, freezer: 120 }, "best_before", 11],
  ["tomatoes", "Tomaten", "Tomatoes", "vegetables", "red", "pantry", { pantry: 5, fridge: 7 }, "best_before", 26],
  ["peppers", "Paprika", "Peppers", "vegetables", "red", "fridge", { fridge: 7 }, "best_before", 14],
  ["cucumber", "Gurke", "Cucumber", "vegetables", "green", "fridge", { fridge: 7 }, "best_before", 16],
  ["onions", "Zwiebeln", "Onions", "vegetables", "amber", "pantry", { pantry: 30 }, "best_before", 10],
  ["carrots", "Karotten", "Carrots", "vegetables", "amber", "fridge", { fridge: 14 }, "best_before", 13],
  ["potatoes", "Kartoffeln", "Potatoes", "vegetables", "cream", "pantry", { pantry: 30 }, "best_before", 7],
  ["lettuce", "Salat", "Lettuce", "vegetables", "green", "fridge", { fridge: 5 }, "best_before", 9],
  ["apples", "Äpfel", "Apples", "fruit", "red", "pantry", { pantry: 14, fridge: 30 }, "best_before", 20],
  ["bananas", "Bananen", "Bananas", "fruit", "butter", "pantry", { pantry: 5 }, "best_before", 24],
  ["lemons", "Zitronen", "Lemons", "fruit", "butter", "pantry", { pantry: 21 }, "best_before", 4],
  ["chicken", "Hähnchenbrust", "Chicken breast", "meat", "peach", "fridge", { fridge: 3, freezer: 180 }, "use_by", 9],
  ["mince", "Hackfleisch", "Minced meat", "meat", "peach", "fridge", { fridge: 1, freezer: 90 }, "use_by", 6],
  ["bread", "Vollkornbrot", "Wholegrain bread", "bakery", "amber", "pantry", { pantry: 5, freezer: 90 }, "best_before", 19],
  ["rolls", "Brötchen", "Bread rolls", "bakery", "cream", "pantry", { pantry: 2, freezer: 60 }, "best_before", 15],
  ["peas", "Erbsen", "Peas", "frozen", "green", "freezer", { freezer: 240 }, "best_before", 3],
  ["pizza", "Pizza", "Pizza", "frozen", "red", "freezer", { freezer: 180 }, "best_before", 5],
  ["mustard", "Senf", "Mustard", "jars", "butter", "pantry", { pantry: 365, fridge: 180 }, "best_before", 2],
  ["jam", "Marmelade", "Jam", "jars", "red", "pantry", { pantry: 365 }, "best_before", 3],
  ["pasta", "Nudeln", "Pasta", "staples", "cream", "pantry", { pantry: 540 }, "best_before", 12],
  ["rice", "Reis", "Rice", "staples", "cream", "pantry", { pantry: 720 }, "best_before", 6],
  ["oat-drink", "Haferdrink", "Oat drink", "drinks", "grey", "pantry", { pantry: 180, fridge: 5 }, "best_before", 8],
  ["orange-juice", "Orangensaft", "Orange juice", "drinks", "amber", "fridge", { fridge: 7 }, "best_before", 5],
];

export const SEED_FOODS: FoodChoice[] = FOOD_ROWS.map(
  ([id, de, en, category, tile, locationKind, shelfLifeDays, dateKind, addCount]) => ({
    id,
    names: { de, en },
    category,
    tile,
    locationKind,
    shelfLifeDays,
    dateKind,
    addCount,
  }),
);

export const SEED_BARCODES: Record<
  string,
  { foodId: string; productName: string; known: boolean } | undefined
> = {
  "4006381333931": { foodId: "milk", productName: "H-Milch 1,5 %, 1 l", known: true },
  "4012345678901": { foodId: "cream", productName: "Schlagsahne 30 %, 200 ml", known: false },
  "4000417025005": { foodId: "yogurt", productName: "Naturjoghurt 3,5 %, 500 g", known: true },
};

const JONAS: Member = {
  id: "u-jonas",
  name: "Jonas",
  initial: "J",
  hue: "blue",
  role: "owner",
  isYou: true,
};
const MIRA: Member = {
  id: "u-mira",
  name: "Mira",
  initial: "M",
  hue: "peach",
  role: "member",
  isYou: false,
};

export const SEED_ME: Me = {
  id: JONAS.id,
  name: JONAS.name,
  language: "de",
  mainHouseholdId: "h-home",
  households: [
    { id: "h-home", name: "Zuhause", isMain: true },
    { id: "h-parents", name: "Bei Mama & Papa", isMain: false },
  ],
};

function locations(prefix: string): Location[] {
  return [
    { id: `${prefix}-fridge`, name: "Kühlschrank", kind: "fridge" },
    { id: `${prefix}-freezer`, name: "Gefrierschrank", kind: "freezer" },
    { id: `${prefix}-pantry`, name: "Vorrat", kind: "pantry" },
  ];
}

type LotRow = {
  food: string;
  at: LocationKind;
  expires: number | null;
  level?: Level;
  units?: number;
  opened?: number;
  by?: Member;
  added?: number;
  confirmed?: number;
  kind?: DateKind;
};

function food(id: string): FoodChoice {
  const found = SEED_FOODS.find((f) => f.id === id);
  if (!found) throw new Error(`seed food ${id} is missing`);
  return found;
}

function lots(prefix: string, rows: LotRow[], today: IsoDate): StockItem[] {
  const places = locations(prefix);
  return rows.map((row, index) => {
    const f = food(row.food);
    const location = places.find((p) => p.kind === row.at) ?? places[0];
    if (!location) throw new Error("seed household has no locations");
    const added = row.added ?? -3;
    return {
      id: `${prefix}-lot-${index}`,
      foodId: f.id,
      names: f.names,
      category: f.category,
      tile: f.tile,
      location,
      level: row.level ?? "full",
      units: row.units ?? 1,
      expiresOn: row.expires === null ? null : addDays(today, row.expires),
      dateKind: row.kind ?? f.dateKind,
      openedOn: row.opened === undefined ? null : addDays(today, row.opened),
      addedOn: addDays(today, added),
      addedBy: row.by ?? null,
      confirmedOn: addDays(today, row.confirmed ?? Math.max(added, -6)),
    };
  });
}

export type SeedHousehold = {
  household: Household;
  stock: StockItem[];
  shopping: ShoppingItem[];
};

export function seedHouseholds(today: IsoDate): SeedHousehold[] {
  const home: Household = {
    id: "h-home",
    name: "Zuhause",
    members: [JONAS, MIRA],
    locations: locations("h-home"),
    thisMonth: { eaten: 14, frozen: 3, discarded: 2 },
    lastMonthDiscarded: 3,
    rescuedThisWeek: 4,
  };
  const parents: Household = {
    id: "h-parents",
    name: "Bei Mama & Papa",
    members: [
      { ...JONAS, role: "member" },
      { id: "u-ute", name: "Ute", initial: "U", hue: "green", role: "owner", isYou: false },
    ],
    locations: locations("h-parents"),
    thisMonth: { eaten: 6, frozen: 1, discarded: 0 },
    lastMonthDiscarded: 1,
    rescuedThisWeek: 1,
  };
  return [
    {
      household: home,
      stock: lots(
        "h-home",
        [
          { food: "cream", at: "fridge", expires: 0, level: "half", opened: -2, by: JONAS },
          { food: "spinach", at: "fridge", expires: -1, by: MIRA },
          { food: "chicken", at: "fridge", expires: 0, by: JONAS, added: -2 },
          { food: "yogurt", at: "fridge", expires: 2, level: "low", by: JONAS },
          { food: "milk", at: "fridge", expires: 3, level: "half", opened: -1, by: JONAS },
          { food: "milk", at: "fridge", expires: 9, by: MIRA, added: -2 },
          { food: "tomatoes", at: "pantry", expires: 5, by: MIRA },
          { food: "bread", at: "pantry", expires: 6, level: "half", opened: -1, by: MIRA },
          { food: "gouda", at: "fridge", expires: 6, by: JONAS, added: -5 },
          { food: "peppers", at: "fridge", expires: 4, by: MIRA, added: -28, confirmed: -28 },
          { food: "butter", at: "fridge", expires: 21, units: 2, by: JONAS },
          { food: "butter", at: "freezer", expires: 80, by: MIRA, added: -40 },
          { food: "apples", at: "pantry", expires: 12, units: 6, by: MIRA },
          { food: "carrots", at: "fridge", expires: 10, by: JONAS },
          {
            food: "mustard",
            at: "pantry",
            expires: 200,
            level: "half",
            opened: -90,
            added: -120,
            confirmed: -90,
          },
          {
            food: "jam",
            at: "pantry",
            expires: 150,
            level: "half",
            opened: -20,
            by: JONAS,
            added: -60,
          },
          { food: "peas", at: "freezer", expires: 120, by: JONAS, added: -30 },
          { food: "pizza", at: "freezer", expires: 60, units: 2, by: MIRA, added: -14 },
          { food: "pasta", at: "pantry", expires: 300, units: 3, by: JONAS, added: -45 },
          { food: "rice", at: "pantry", expires: 400, level: "half", by: MIRA, added: -60 },
          { food: "onions", at: "pantry", expires: 20, by: JONAS, added: -10 },
          { food: "mince", at: "freezer", expires: 70, by: JONAS, added: -20 },
        ],
        today,
      ),
      shopping: [
        {
          id: "s-1",
          name: "Eier",
          foodId: "eggs",
          units: 1,
          source: "auto",
          addedBy: null,
          checked: false,
        },
        {
          id: "s-2",
          name: "Haferdrink",
          foodId: "oat-drink",
          units: 2,
          source: "auto",
          addedBy: null,
          checked: false,
        },
        {
          id: "s-3",
          name: "Frischkäse",
          foodId: "cream-cheese",
          units: 1,
          source: "auto",
          addedBy: null,
          checked: false,
        },
        {
          id: "s-4",
          name: "Vollkornbrot",
          foodId: "bread",
          units: 1,
          source: "manual",
          addedBy: MIRA,
          checked: false,
        },
        {
          id: "s-5",
          name: "Zwiebeln",
          foodId: "onions",
          units: 1,
          source: "manual",
          addedBy: JONAS,
          checked: false,
        },
        {
          id: "s-6",
          name: "Kaffeebohnen",
          foodId: null,
          units: 1,
          source: "manual",
          addedBy: MIRA,
          checked: false,
        },
        {
          id: "s-7",
          name: "Spinat",
          foodId: "spinach",
          units: 1,
          source: "manual",
          addedBy: JONAS,
          checked: true,
        },
        {
          id: "s-8",
          name: "Joghurt",
          foodId: "yogurt",
          units: 2,
          source: "auto",
          addedBy: null,
          checked: true,
        },
      ],
    },
    {
      household: parents,
      stock: lots(
        "h-parents",
        [
          { food: "potatoes", at: "pantry", expires: 25, units: 2 },
          { food: "milk", at: "fridge", expires: 5 },
          { food: "eggs", at: "fridge", expires: 14, units: 2 },
          { food: "lettuce", at: "fridge", expires: 3 },
          { food: "peas", at: "freezer", expires: 200 },
        ],
        today,
      ),
      shopping: [],
    },
  ];
}
