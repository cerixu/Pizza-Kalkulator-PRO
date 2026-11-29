import test from "node:test";
import assert from "node:assert/strict";
import { calculateDough, freshYeastPercent } from "../engine.js";

test("ball mode resolves flour from total dough mass", () => {
  const r = calculateDough({mode:"balls",balls:4,ballWeight:250,hydration:65,salt:2.8,yeast:.2});
  assert.ok(Math.abs(r.total - 1000) < 1e-8);
  assert.ok(Math.abs(r.flour - 595.2380952380952) < 1e-8);
  assert.ok(Math.abs(r.water - 386.9047619047619) < 1e-8);
});

test("starter 1:1:2 has exact seed/feed mass and balanced flour/water", () => {
  const flour = 15846;
  const r = calculateDough({mode:"flour",flour,hydration:65,salt:2.8,leaven:"starter",starterPct:103/flour*100});
  assert.ok(Math.abs(r.starterSeed - 103) < 1e-8);
  assert.ok(Math.abs(r.starterFlour - 103) < 1e-8);
  assert.ok(Math.abs(r.starterWater - 206) < 1e-8);
  assert.ok(Math.abs(r.starterTotal - 412) < 1e-8);
  assert.ok(r.starterValid && r.massBalanceValid);
  assert.ok(Math.abs(r.doughFlour + r.starterFlour + r.starterMotherFlour - flour) < 1e-7);
  assert.ok(Math.abs(r.doughWater + r.starterWater + r.starterMotherWater - r.water) < 1e-7);
});

test("sourdough mass is included once in final dough weight", () => {
  const r = calculateDough({mode:"flour",flour:1000,hydration:65,salt:2.8,leaven:"starter",starterPct:.65});
  assert.ok(Math.abs(r.total - (1000+650+28)) < 1e-8);
});

test("yeast factors preserve fresh/dry/instant ratios", () => {
  assert.equal(freshYeastPercent(24,"fresh"),.25);
  assert.equal(freshYeastPercent(24,"dry"),.1);
  assert.ok(Math.abs(freshYeastPercent(24,"instant")-.0825)<1e-12);
});
