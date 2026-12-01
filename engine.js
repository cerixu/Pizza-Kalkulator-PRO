/* Pure pizza math. Flour is always 100%; starter ingredients are included in total flour and water. */
const nn = value => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};

export function calculateDough({
  mode = "balls", balls = 0, ballWeight = 250, flour = 0,
  hydration = 0, salt = 0, oil = 0, yeast = 0,
  leaven = "yeast", starterPct = 0, lievitoPct = 4
} = {}) {
  const h = nn(hydration), s = nn(salt), o = nn(oil);
  const y = leaven === "starter" || leaven === "lievito" ? 0 : nn(yeast);
  const lievito = leaven === "lievito" ? nn(lievitoPct) : 0;
  const target = nn(balls) * nn(ballWeight);
  const pctSum = 100 + h + s + o + y + lievito;
  const totalFlour = mode === "flour" ? nn(flour) : (pctSum > 0 ? target / (pctSum / 100) : 0);
  const totalWater = totalFlour * h / 100;
  const saltGrams = totalFlour * s / 100;
  const oilGrams = totalFlour * o / 100;
  const yeastGrams = totalFlour * y / 100;
  // Dry composite sourdough preparation: counted in dough mass, not as hydrated 1:1:2 starter.
  const lievitoGrams = totalFlour * lievito / 100;

  // Seed is mature 100%-hydration starter. Feed ratio by mass: 1 seed : 1 flour : 2 water.
  const starterSeed = leaven === "starter" ? totalFlour * nn(starterPct) / 100 : 0;
  const starterFlour = starterSeed;
  const starterWater = starterSeed * 2;
  const starterTotal = starterSeed * 4;
  const starterMotherFlour = starterSeed / 2;
  const starterMotherWater = starterSeed / 2;
  const starterFlourContribution = starterSeed * 1.5;
  const starterWaterContribution = starterSeed * 2.5;
  const doughFlour = totalFlour - starterFlourContribution;
  const doughWater = totalWater - starterWaterContribution;
  const totalDough = totalFlour + totalWater + saltGrams + oilGrams + yeastGrams + lievitoGrams;
  const massBalanceValid =
    Math.abs(doughFlour + starterFlourContribution - totalFlour) < 1e-7 &&
    Math.abs(doughWater + starterWaterContribution - totalWater) < 1e-7;
  const starterValid = doughFlour >= -1e-9 && doughWater >= -1e-9;
  const weight = nn(ballWeight);
  const ballCount = mode === "flour" ? (weight > 0 ? Math.floor((totalDough + 1e-8) / weight) : 0) : Math.floor(nn(balls));
  const remainder = mode === "flour" && weight > 0 ? Math.max(0, totalDough - ballCount * weight) : 0;

  return {
    flour: totalFlour, water: totalWater, salt: saltGrams, oil: oilGrams, yeast: yeastGrams, lievitoGrams,
    total: totalDough, pctSum, starterSeed, starterFlour, starterWater, starterTotal,
    starterMotherFlour, starterMotherWater, starterFlourContribution, starterWaterContribution,
    doughFlour, doughWater, starterValid, massBalanceValid, balanceValid: starterValid && massBalanceValid,
    ballCount, remainder, hydrationActual: totalFlour > 0 ? totalWater / totalFlour * 100 : 0
  };
}

export function freshYeastPercent(equivalentHours, yeastType = "fresh") {
  const hours = nn(equivalentHours);
  if (hours <= 0) return null;
  const factor = yeastType === "dry" ? 0.4 : yeastType === "instant" ? 0.33 : 1;
  return Math.max(0.02, Math.min(3, 6 / hours)) * factor;
}
