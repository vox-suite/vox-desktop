import { test } from "node:test";
import assert from "node:assert/strict";
import {
  wordErrorRate,
  estimatedCost,
  blendedRate,
} from "../src/features/meetings/benchmark.ts";
test("word error counts substitutions, deletions and insertions", () => {
  assert.equal(wordErrorRate("One, TWO!", "one two"), 0);
  assert.equal(wordErrorRate("we’re ready", "we're ready"), 0);
  assert.equal(wordErrorRate("one two", "one too"), 0.5);
  assert.equal(wordErrorRate("one two", "one"), 0.5);
  assert.equal(wordErrorRate("one", "one two three"), 2);
  assert.equal(wordErrorRate("हेलो दुनिया", "हेलो दुनिया"), 0);
  assert.equal(wordErrorRate("ok", ""), 1);
  assert.equal(wordErrorRate("…", "hi"), null);
});
test("duration based cost scales with the chosen rate", () => {
  assert.equal(estimatedCost(30, blendedRate), 0.0016);
  assert.equal(estimatedCost(15, 0.04), 0.01);
});
