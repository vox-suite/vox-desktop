import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assembly,
  assemble,
  section,
  pose,
  spokenFocus,
} from "../src/features/blueprint/rig.ts";
import { sceneSchema } from "../src/features/blueprint/scene.ts";
import { Blueprint } from "../src/features/blueprint/document.ts";

test("assemblies join at shared ports and can be placed beside other drawings", () => {
  const rig = assembly.parse([
    "rig",
    2,
    [
      ["spring", "Return", 45, "none"],
      ["piston", "Pump", 70, "liquid"],
      ["valve", "Check valve", 50, "liquid"],
    ],
    [100, 95, 340],
  ]);
  const { pieces, shaft } = assemble(rig[2]);
  assert.equal(shaft, null);
  for (let i = 1; i < pieces.length; i++) {
    assert.equal(pieces[i - 1].x + pieces[i - 1].w, pieces[i].x);
    assert.equal(pieces[i - 1].b, pieces[i].a);
  }
  const scene = [
    rig,
    [
      "rig",
      1,
      [
        ["coil", "Winding", 70, "current"],
        ["wave", "Output", 60, "none"],
      ],
      [100, 239, 300],
    ],
    ["line", 20, 20, 45, 21],
  ];
  const doc = new Blueprint();
  assert.ok(doc.context().rig_v1);
  assert.ok(
    doc.receive(
      {
        token: doc.context().token,
        operations: [{ kind: "add", id: "a", label: "Circuit", scene }],
      },
      "",
    ),
  );
  const copy = new Blueprint();
  copy.restore(doc.serialize());
  assert.deepEqual(copy.context().steps[0].scene, scene);
});
test("arbitrary seeks preserve rod length and shaft coupling", () => {
  const { pieces, shaft } = assemble([
    ["rotor", "A", 72, "air"],
    ["duct", "Housing", 90, "air"],
    ["stack", "B", 80, "air"],
  ]);
  assert.deepEqual(shaft, [pieces[0].x, pieces[2].x + pieces[2].w]);
  for (const t of [1, 0.32, 0.79, 0, 0.32]) {
    const { piston, crankX, crankY, lift } = pose(t);
    assert.ok(
      Math.abs(Math.hypot(piston - 0.2 - crankX, crankY) - 0.46) < 1e-9,
    );
    assert.ok(lift >= 0 && lift <= 1);
  }
});
test("wire format requires bounded, independently playable geometry", () => {
  const part = ["rotor", "Drive", 68, "air"];
  for (const scene of [
    [["rig", 2, [part]]],
    [["spot", 1]],
    [["rig", 0, Array(9).fill(part)]],
    [["rig", 0, [part], [80, 160, 600]]],
    [["rig", 0, [part], [0, 30, 300]]],
    [["rig", 0, [["script", "x", 68, "air"]]]],
    [["rig", 0, [["wave", "x", 200, "air"]]]],
    [
      ["rig", 0, Array(8).fill(part)],
      ["rig", 1, Array(5).fill(part)],
    ],
  ])
    assert.equal(sceneSchema.safeParse(scene).success, false);
});

test("spoken names cue the longest unique part at its recorded word and seek backwards", () => {
  const r = assembly.parse([
    "rig",
    0,
    [
      ["coil", "Field", 64, "current"],
      ["wave", "Field wave", 80, "none"],
      ["rotor", "Rotor", 60, "air"],
    ],
  ]);
  const words: [number, number][] = [
    [10, 25],
    [30, 48],
    [54, 69],
    [70, 91],
  ];
  const f = spokenFocus(r, "Field wave, then ROTOR.", words)!;
  assert.deepEqual([0, 10, 55, 70, 20].map(f), [0, 2, 0, 3, 2]);
  assert.equal(spokenFocus(r, "No alignment", words), undefined);
  r[1] = 2;
  assert.equal(spokenFocus(r, "Field wave, then ROTOR.", words), undefined);
});

test("section preserves shared ports and reserves clearance around rotating hubs", () => {
  const { pieces, axial } = section([
    ["duct", "Feed", 116, "air"],
    ["rotor", "Drive", 28, "air"],
    ["duct", "Return", 60, "air"],
  ]);
  assert.equal(axial, true);
  assert.equal(pieces[0].b, pieces[1].a);
  assert.equal(pieces[1].b, pieces[2].a);
  assert.ok(pieces[1].a > pieces[1].b && pieces[1].b > 15);
  assert.equal(section([["duct", "Water", 28, "liquid"]]).pieces[0].b, 14);
});
