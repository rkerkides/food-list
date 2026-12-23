/**
 * The shared cuisine vocabulary. Labels here are the canonical values stored on
 * places; aliases let imports and older records converge without losing data.
 */
export const STANDARD_CUISINES = [
  "American",
  "American Barbecue",
  "Asian",
  "Asian Fusion",
  "Bakery",
  "Bao",
  "Bar Food",
  "Breakfast",
  "Brunch",
  "Burger",
  "Cafe",
  "Chicken",
  "Chinese",
  "Cocktails",
  "Coffee",
  "Comfort Food",
  "Contemporary",
  "Crepes",
  "Cypriot",
  "Cypriot Street Food",
  "Dessert",
  "European",
  "Fish and Chips",
  "French",
  "Fusion",
  "Greek",
  "Grill",
  "Ice Cream",
  "Indian",
  "International",
  "Italian",
  "Japanese",
  "Juice",
  "Kebab",
  "Korean",
  "Lebanese",
  "Mediterranean",
  "Mexican",
  "Middle Eastern",
  "Pasta",
  "Pizza",
  "Regional",
  "Russian",
  "Salad",
  "Sandwich",
  "Seafood",
  "Spanish",
  "Steakhouse",
  "Street Food",
  "Sushi",
  "Tacos",
  "Tapas",
  "Tea",
  "Thai",
  "Turkish",
  "Ukrainian",
  "Vegan",
  "Vegetarian",
  "Vietnamese",
  "Wine Bar",
] as const;

export const CUISINE_ALIASES: Record<string, string> = {
  bbq: "American Barbecue",
  barbecue: "American Barbecue",
  burgers: "Burger",
  "asian fusion": "Asian Fusion",
  "street food": "Street Food",
  "wine bar": "Wine Bar",
  sandwiches: "Sandwich",
  // Values OpenStreetMap contributors commonly use for the same thing.
  "coffee shop": "Coffee",
  coffeeshop: "Coffee",
  crepe: "Crepes",
  fish: "Seafood",
  "fish and chips": "Fish and Chips",
  "ice-cream": "Ice Cream",
  "italian pizza": "Pizza",
  kebap: "Kebab",
  local: "Regional",
  "steak house": "Steakhouse",
  steak: "Steakhouse",
};

function key(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

const STANDARD_BY_KEY = new Map(STANDARD_CUISINES.map((name) => [key(name), name]));

/** Returns a canonical label for a known cuisine, otherwise a tidy custom label. */
export function normalizeCuisineName(value: string, customNames: readonly string[] = []): string {
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const normalized = key(cleaned);
  const custom = customNames.find((name) => key(name) === normalized);
  return custom ?? CUISINE_ALIASES[normalized] ?? STANDARD_BY_KEY.get(normalized) ?? cleaned;
}

/** Normalises aliases, removes blanks, and de-duplicates case-insensitively. */
export function normalizeCuisineList(values: readonly string[], customNames: readonly string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const cuisine = normalizeCuisineName(value, customNames);
    const cuisineKey = key(cuisine);
    if (!cuisine || seen.has(cuisineKey)) continue;
    seen.add(cuisineKey);
    result.push(cuisine);
  }
  return result;
}

export function cuisineKey(value: string): string {
  return key(value);
}
