import test from "node:test";
import assert from "node:assert/strict";
import { analyzeFermentation } from "../fermentation.js";

const point=(hours,progress,extra={})=>({
  at:new Date(Date.UTC(2026,0,1,hours)).toISOString(),
  progress,phase:"fridge",temp:4,structure:"elastic",...extra
});

test("does not forecast from fewer than five observations",()=>{
  const result=analyzeFermentation([point(0,0),point(4,15),point(8,35),point(12,55)]);
  assert.equal(result.fit,null);
  assert.match(result.reason,/5 obserwacji/);
});

test("fits a Gompertz growth curve to a sufficiently spread visual series",()=>{
  const data=[point(0,0),point(4,12),point(8,38),point(12,68),point(16,87),point(20,96)];
  const result=analyzeFermentation(data,75);
  assert.ok(result.fit);
  assert.ok(result.fit.r2>.7);
  assert.ok(["forecast","reached"].includes(result.targetEstimate.status));
  assert.ok(result.targetAt);
});

test("does not extrapolate through a room-to-fridge stage change",()=>{
  const data=[
    point(0,0,{phase:"room",temp:23}),
    point(1,15,{phase:"room",temp:23}),
    point(2,35,{phase:"room",temp:23}),
    point(3,55,{phase:"room",temp:23}),
    point(5,65,{phase:"fridge",temp:4})
  ];
  const result=analyzeFermentation(data,75);
  assert.equal(result.observations.length,1);
  assert.equal(result.fit,null);
});

test("records an observed decline without inventing its exact peak time",()=>{
  const data=[point(0,0),point(4,30),point(8,70),point(12,"decline",{structure:"falling"})];
  const result=analyzeFermentation(data);
  assert.ok(result.observedPeak);
  assert.equal(result.observedPeak.to,new Date(data[3].at).getTime());
});

test("accepts missing temperature and keeps observations",()=>{
  const data=[point(0,0,{temp:""}),point(4,20,{temp:""}),point(8,48,{temp:""}),point(12,72,{temp:""})];
  const result=analyzeFermentation(data);
  assert.equal(result.observations.length,4);
  assert.equal(result.tempRange,null);
});


test("an explicit plateau blocks forecasting beyond the plateau",()=>{
  const data=[
    point(0,0),point(4,20),point(8,40),point(12,48),point(16,"plateau")
  ];
  const result=analyzeFermentation(data,100);
  assert.equal(result.observedPlateau,new Date(data[4].at).getTime());
  assert.equal(result.targetEstimate.status,"plateau");
  assert.equal(result.targetAt,null);
});

test("splits a series after a large measured dough-temperature change",()=>{
  const data=[
    point(0,0,{temp:22}),
    point(4,20,{temp:22}),
    point(8,35,{temp:22}),
    point(12,40,{temp:4})
  ];
  const result=analyzeFermentation(data,75);
  assert.equal(result.observations.length,1);
  assert.equal(result.fit,null);
});
