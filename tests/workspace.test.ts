import test from "node:test";
import assert from "node:assert/strict";
import { matchSubject } from "../src/features/blueprint/subject.ts";
test("voice library resolution prefers a specific title and surfaces ambiguous matches", () => {
  const a = { title: "Integrals by parts" },
    b = { title: "Integral practice" },
    c = { title: "Integrals" };
  assert.deepEqual(matchSubject("integral", [a, b, c]), [c]);
  assert.deepEqual(matchSubject("INTEGRALS", [a, b]), [a, b]);
  assert.deepEqual(matchSubject("Force", [a, b]), []);
  assert.deepEqual(matchSubject("art", [{ title: "Cartography" }]), []);
  assert.deepEqual(matchSubject("", [a]), []);
});

test("voice resumes rephrased lessons without dropping qualifiers", () => {
  const saved = { title: "Integrals" };
  const other = { title: "Introduction to derivatives" };
  for (const query of [
    "Integration",
    "Integrating 2x step by step",
    "Can we resume my integration lesson?",
  ]) {
    assert.deepEqual(matchSubject(query, [saved, other]), [saved]);
  }
  const parts = { title: "Integration by parts" };
  const sub = { title: "Integration by substitution" };
  assert.deepEqual(matchSubject("Integrals by parts", [sub, parts, saved]), [
    parts,
  ]);
  assert.deepEqual(matchSubject("Integration", [parts, sub]), [parts, sub]);
  assert.deepEqual(matchSubject("Integration by substitution", [parts]), []);
  assert.deepEqual(
    matchSubject("Lesson 3: engine cycles", [
      { title: "Lesson 2: engine cycles" },
    ]),
    [],
  );
  assert.deepEqual(matchSubject("Practice lesson", [saved]), []);
  assert.deepEqual(matchSubject("C++", [{ title: "C#" }]), []);
  assert.deepEqual(matchSubject("सौर ऊर्जा", [{ title: "सौर ऊर्जा" }]), [
    { title: "सौर ऊर्जा" },
  ]);
});

test("alternative titles must match a whole topic and never outrank a direct title", () => {
  const a = { title: "Refraction" },
    b = { title: "Bending of light" },
    c = { title: "Optical refraction" };
  const query = "Why rays change direction between materials";
  assert.deepEqual(matchSubject(query, [a, c], ["Refraction"]), [a]);
  assert.deepEqual(matchSubject(query, [c], ["Refraction"]), []);
  assert.deepEqual(
    matchSubject(query, [a, b], ["Refraction", "Bending light"]),
    [a, b],
  );
  assert.deepEqual(matchSubject("Bending of light", [a, b], ["Refraction"]), [
    b,
  ]);
  assert.deepEqual(matchSubject("", [a], ["Refraction"]), []);
  assert.deepEqual(matchSubject("Refraction", [a, { ...a }]), [a, a]);
});
