import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Blueprint,
  podcast,
  typeset,
} from "../src/features/blueprint/document.ts";

test("voice and pointer edits are atomic, scoped to a selection and replay safe", () => {
  const b = new Blueprint();
  const c = new Blueprint();
  const edit = { token: b.context().token, operations: podcast };
  assert(!c.receive(edit, "other account"));
  assert(b.receive(edit, "draw"));
  assert(!b.receive(edit, "repeat"));
  const snapshot = b.context();
  assert.equal(snapshot.steps.length, 4);
  assert.equal(snapshot.links.length, 3);
  b.select("research");
  assert(
    !b.receive(
      { token: snapshot.token, operations: [{ kind: "undo" }] },
      "old selection",
    ),
  );
  const before = b.snapshot().drawing;
  assert(
    !b.receive(
      {
        token: b.context().token,
        operations: [
          { kind: "title", label: "New title" },
          { kind: "connect", from: "missing", to: "edit" },
        ],
      },
      "invalid",
    ),
  );
  assert.equal(b.snapshot().drawing, before);
  assert(
    !b.receive(
      { token: b.context().token, operations: [{ kind: "clear" }] },
      "forbidden",
    ),
  );
  assert(
    !b.receive(
      {
        token: b.context().token,
        operations: [{ kind: "edit", id: "edit", label: "test", html: "no" }],
      },
      "unknown",
    ),
  );
  assert(b.apply([{ kind: "move", id: "edit", x: 52, y: 120 }]));
  assert(b.apply([{ kind: "remove", id: "edit" }]));
  assert.equal(b.context().links.length, 1);
  assert(b.apply([{ kind: "undo" }]));
  assert.equal(b.snapshot().drawing.steps[2].x, 52);
  assert.equal(b.context().links.length, 3);
  assert(b.apply([{ kind: "undo" }]));
  assert.equal(b.snapshot().drawing, before);
  assert(b.apply([{ kind: "redo" }]));
  assert(b.apply([{ kind: "title", label: "Changed" }]));
  assert(!b.canRedo);
});
test("safe math and emoji survive revisions", () => {
  const b = new Blueprint();
  const label = "Engineer 👩🏽‍💻 λ ± 💡";
  const math = "\\frac{1}{x+1}";
  assert(b.apply([{ kind: "add", id: "a", label, math }]));
  assert.match(typeset(math), /mathml/);
  assert(!b.apply([{ kind: "edit", id: "a", label, math: "\\href{bad}{x}" }]));
  assert(!b.apply([{ kind: "edit", id: "a", label, math: "\\frac{" }]));
  assert.deepEqual(b.context().steps, [
    { id: "a", label, math, line: 1, note: undefined },
  ]);
});
test("an outstanding reply cannot replace a new manual edit", async () => {
  const b = new Blueprint();
  const task = b.ask("make a plan", async (_, ctx) => ({
    reply: "ok",
    blueprint: { token: ctx.token, operations: podcast },
  }));
  b.apply([{ kind: "add", id: "a", label: "Hand drawn" }]);
  await task;
  assert.equal(b.context().steps.length, 1);
  assert.equal(b.snapshot().busy, false);
});

test("both long sheets keep the selected row in an 8KiB voice frame and reject overflow", () => {
  for (const topic of ["integrals", "engine"] as const) {
    const b = new Blueprint();
    assert(
      b.receive(
        {
          token: b.context().token,
          operations: [{ kind: "sheet", topic, count: 2048 }],
        },
        "",
      ),
    );
    const rows = b.snapshot().drawing.steps;
    assert.equal(rows.length, 2048);
    assert.equal(new Set(rows.map((row) => row.id)).size, 2048);
    if (topic === "integrals")
      for (const row of rows) assert.match(typeset(row.math!), /katex/);
    else
      for (let i = 1; i < rows.length; i++)
        assert(rows[i].angle! > rows[i - 1].angle!);
    assert(!b.apply([{ kind: "add", id: "too-many", label: "excess" }]));
    assert(!b.apply([{ kind: "sheet", topic, count: 2049 }]));
    assert.equal(b.snapshot().drawing.steps, rows);
    for (const line of [1, 1024, 2048]) {
      assert(
        b.receive(
          { token: b.context().token, operations: [{ kind: "focus", line }] },
          "",
        ),
      );
      const context = b.context();
      assert(
        context.steps.some((s) => s.line === line && s.id === context.selected),
      );
      assert(
        Buffer.byteLength(
          JSON.stringify({ type: "blueprint_context", context }),
        ) < 8192,
      );
    }
    assert(
      b.apply([
        {
          kind: "edit",
          id: rows[2047].id,
          label: "Changed",
          note: "Edited by voice",
        },
      ]),
    );
    assert(b.apply([{ kind: "undo" }]));
    assert.equal(b.snapshot().drawing.steps, rows);
    assert(b.apply([{ kind: "undo" }]));
    assert.equal(b.context().total, 0);
  }
});
test("ink accepts drawing coordinates only", () => {
  const b = new Blueprint();
  const op = {
    kind: "add",
    id: "line",
    label: "Section A",
    sketch: [
      [
        [1, 2],
        [80, 90],
      ],
    ],
  };
  const token = b.context().token;
  assert(
    !b.receive(
      {
        token,
        operations: [
          {
            ...op,
            sketch: [
              [
                [1, 2],
                [601, 90],
              ],
            ],
          },
        ],
      },
      "",
    ),
  );
  assert(b.receive({ token, operations: [op] }, ""));
  assert.deepEqual(b.snapshot().drawing.steps[0].sketch, op.sketch);
});

test("Vox controls clip timing and the selected slide follows the user back to Sheet view", () => {
  const b = new Blueprint();
  const send = (...operations: unknown[]) =>
    b.receive({ token: b.context().token, operations }, "");
  assert(
    send(
      { kind: "sheet", topic: "engine", count: 12 },
      {
        kind: "playback",
        fps: 24,
        ms: 1500,
        text_ms: 4000,
        line: 7,
        play: true,
      },
    ),
  );
  assert.deepEqual(b.context().playback, {
    fps: 24,
    ms: 1500,
    text_ms: 4000,
    line: 7,
  });
  assert.equal(b.snapshot().presentation?.play, true);
  assert.equal(b.snapshot().drawing.steps[5].text_ms, undefined);
  for (const bad of [{ fps: 31 }, { text_ms: -1 }, { ms: 249 }, { line: 13 }])
    assert(!send({ kind: "playback", ...bad }));
  b.select(b.snapshot().drawing.steps[9].id);
  assert.equal(b.context().playback?.line, 10);
  b.present(false);
  assert.equal(b.context().playback, undefined);
  assert.equal(b.snapshot().scrollTo?.index, 9);
});
