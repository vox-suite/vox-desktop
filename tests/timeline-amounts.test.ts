import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createAmountLoader,
  type Amount,
} from "../src/features/timeline/amounts.ts";

const amount: Amount = {
  direction: "debit",
  amount_minor: "123",
  currency: "INR",
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

test("30 visible rows share one request, duplicates share results and remounts refresh", async () => {
  const requests: string[][] = [];
  const seen: Amount[] = [];
  const load = createAmountLoader({
    amounts: async (ids) => {
      requests.push(ids);
      return Object.fromEntries(ids.map((id) => [id, amount]));
    },
    transaction: async () => assert.fail(),
  });
  const ids = Array.from({ length: 30 }, (_, i) => String(i));
  for (const id of ids) load(id, (value) => seen.push(value));
  load("1", (value) => seen.push(value));
  load("hidden", () => assert.fail())();
  await flush();
  assert.deepEqual(requests, [ids]);
  assert.equal(seen.length, 31);
  load("1", (value) => seen.push(value));
  await flush();
  assert.deepEqual(requests[1], ["1"]);
});

test("batch size is bounded and missing or denied events never trigger detail requests", async () => {
  const sizes: number[] = [];
  let fallback = 0;
  let delivered = 0;
  const load = createAmountLoader({
    amounts: async (ids) => {
      sizes.push(ids.length);
      if (ids.length === 50)
        throw Error("Connector request failed: 403 Forbidden");
      return {};
    },
    transaction: async () => {
      fallback++;
      return amount;
    },
  });
  for (let i = 0; i < 51; i++) load(String(i), () => delivered++);
  await flush();
  assert.deepEqual(sizes, [50, 1]);
  assert.equal(fallback, 0);
  assert.equal(delivered, 0);
});

test("older Core fallback strips private fields and ignores unmounted rows", async () => {
  const seen: Amount[] = [];
  const load = createAmountLoader({
    amounts: async () => {
      throw Error("Connector request failed: 404 Not Found");
    },
    transaction: async () => ({
      ...amount,
      merchant: "private",
      source: "fold",
    }),
  });
  load("visible", (value) => seen.push(value));
  await flush();
  assert.deepEqual(seen, [amount]);
  const pending = Promise.withResolvers<Record<string, Amount>>();
  const other = createAmountLoader({
    amounts: () => pending.promise,
    transaction: async () => assert.fail(),
  });
  const cancel = other("gone", (value) => seen.push(value));
  await flush();
  cancel();
  pending.resolve({ gone: amount });
  await flush();
  assert.deepEqual(seen, [amount]);
});
