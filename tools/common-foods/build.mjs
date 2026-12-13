// Builds Forge.Web/src/commonFoods.json from seed.mjs: each food's nutrients and portions from USDA FoodData Central,
// per one serving of its chosen portion, worked out as usdaResult in Forge.Web/src/foodSearch.ts does.
// Run from the repo root with a free key from https://fdc.nal.usda.gov/api-key-signup (never commit it):
//   USDA_API_KEY=... node tools/common-foods/build.mjs
import { writeFileSync } from "node:fs";
import seed from "./seed.mjs";

const key = process.env.USDA_API_KEY;
if (!key) {
  throw new Error("Set USDA_API_KEY.");
}

// USDA's foods, 20 to a request.
const details = new Map();
const ids = seed.map((s) => s.fdcId);
for (let i = 0; i < ids.length; i += 20) {
  const response = await fetch(`https://api.nal.usda.gov/fdc/v1/foods?api_key=${encodeURIComponent(key)}&fdcIds=${ids.slice(i, i + 20).join(",")}`);
  if (!response.ok) {
    throw new Error(`USDA answered ${response.status}.`);
  }
  for (const food of await response.json()) {
    details.set(food.fdcId, food);
  }
}

// Every problem at once, so one run lists all the seed fixes needed.
const problems = [];
const foods = seed.map((s) => {
  const food = details.get(s.fdcId);
  if (!food) {
    problems.push(`${s.name}: USDA has no food ${s.fdcId}.`);
    return null;
  }
  // Each label once, in USDA's order, the chosen one first.
  const portions = (food.foodPortions ?? [])
    .filter((p) => p.gramWeight > 0 && label(p))
    .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0))
    .map((p) => ({ label: label(p), grams: p.gramWeight }));
  const chosen = portions.find((p) => p.label === s.portion && (s.grams === undefined || p.grams === s.grams));
  if (!chosen) {
    problems.push(`${s.name}: no portion "${s.portion}" in ${food.description}: ${portions.map((p) => `${p.label} = ${p.grams} g`).join("; ")}`);
    return null;
  }
  const serving = { label: s.label ?? chosen.label, grams: chosen.grams };
  const shown = [serving, ...portions.filter((p) => p !== chosen)].filter((p, i, all) => all.findIndex((q) => q.label === p.label) === i);

  // Nutrients are per 100 g; a nutrient the food doesn't list stays null: unknown, not zero.
  const nutrient = (...numbers) =>
    numbers.map((n) => food.foodNutrients.find((x) => x.nutrient?.number === n && x.nutrient.unitName?.toUpperCase() !== "KJ")?.amount).find((v) => v != null) ?? null;
  const per = (value, digits) => (value == null ? null : round((value * serving.grams) / 100, digits));
  const calories = per(nutrient("208", "957", "958"), 0);
  if (!(calories > 0)) {
    problems.push(`${s.name}: no calories in ${food.description}.`);
    return null;
  }
  return {
    food: {
      name: s.name,
      serving: `${serving.label} (${round(serving.grams, 1)} g)`,
      calories,
      protein: per(nutrient("203") ?? 0, 1),
      carbs: per(nutrient("205") ?? 0, 1),
      fat: per(nutrient("204") ?? 0, 1),
      fiber: per(nutrient("291"), 1),
      sugar: per(nutrient("269"), 1),
      sodium: per(nutrient("307"), 0),
      grams: serving.grams,
      portions: shown,
    },
    aliases: s.aliases,
    fdcId: s.fdcId,
  };
});

for (const field of ["name", "fdcId"]) {
  const seen = new Set();
  for (const s of seed) {
    const value = field === "name" ? s.name.toLowerCase() : s.fdcId;
    if (seen.has(value)) {
      problems.push(`Two foods with ${field} ${value}.`);
    }
    seen.add(value);
  }
}
if (problems.length > 0) {
  throw new Error(problems.join("\n"));
}

// One food a line, so a change shows as its own line in a diff.
writeFileSync(new URL("../../Forge.Web/src/commonFoods.json", import.meta.url), `[\n${foods.map((f) => JSON.stringify(f)).join(",\n")}\n]\n`);
console.log(`Wrote ${foods.length} foods.`);

// A portion's name as portionLabel in foodSearch.ts gives it ("1 medium", "1 cup, sliced"), with USDA's notes in brackets left out:
// "1 medium (7" to 7-7/8" long)" is "1 medium".
function label(p) {
  let text;
  if (p.modifier && /^\d+$/.test(p.modifier)) {
    text = p.portionDescription === "Quantity not specified" ? "1 serving" : p.portionDescription;
  } else if (p.amount > 0) {
    const name = p.measureUnit?.name;
    const unit = name === "RACC" ? "serving" : !name || name === "undetermined" ? (p.modifier ?? p.portionDescription) : name;
    text = unit ? `${Number(p.amount.toFixed(2))} ${unit}` : null;
  }
  return text?.replace(/\s*\([^)]*\)/g, "").trim() || null;
}

// Rounds as .NET's Math.Round does: a half goes to the even neighbor (2.5 is 2, 3.5 is 4).
function round(value, digits) {
  const scale = 10 ** digits;
  const scaled = Number((value * scale).toFixed(6));
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const whole = diff > 0.5 || (diff === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
  return whole / scale;
}
