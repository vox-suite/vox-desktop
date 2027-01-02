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
