import { test } from "node:test";
import assert from "node:assert/strict";
import { Blueprint } from "../src/features/blueprint/document.ts";
import {
  sceneSchema,
  gearPath,
  solveGears,
  rotation,
} from "../src/features/blueprint/scene.ts";

const near = (x: number, y: number) =>
  assert.ok(Math.abs(x - y) < 1e-7, `${x} != ${y}`);
test("a chain preserves pitch velocity and tooth phase on arbitrary seeks", () => {
  for (const [input, output, bearing] of [
    [20, 60, 0],
    [27, 53, 72],
    [56, 19, -19],
    [31, 42, 185],
  ]) {
    const [a, b, c] = solveGears(
      sceneSchema.parse([
        ["gear", "a", 210, 135, input, 4, 1],
        ["mesh", "b", "a", output, bearing],
        ["mesh", "c", "b", 24, 90],
      ]),
    );
    near(Math.hypot(a.x - b.x, a.y - b.y), a.radius + b.radius);
    near(a.turns * a.radius, -b.turns * b.radius);
    near(a.turns * a.radius, c.turns * c.radius);
    for (const t of [0, 0.732, 1, 0.5, 0.732]) {
      const pitches =
        ((bearing - rotation(a, t)) * input) / 360 +
        ((bearing + 180 - rotation(b, t)) * output) / 360;
      near(pitches - Math.floor(pitches), 0.5);
    }
    assert.equal(gearPath(a).split("L").length, 14 * input);
    assert(!gearPath(a).includes("NaN"));
  }
});
test("bounded scenes, no cycles, markup, partial acceptance or timing mutations", () => {
  const store = new Blueprint();
  const invalid = [
    [
      ["gear", "in", 50, 50, 20, 3, 1],
      ["mesh", "in", "in", 60, 0],
    ],
    [["mesh", "out", "unknown", 60, 0]],
    [["move", 3, 4, [["move", 3, 4, []]]]],
    [["circle", 10, 5, -1]],
    [["gear", "in", 50, 50, 100000, 3, 1]],
    [["svg", "<script/>"]],
    Array(33).fill(["circle", 5, 5, 1]),
  ];
  for (const scene of invalid) {
    const { token } = store.context();
    assert.equal(
      store.receive(
        {
          token,
          operations: [
            { kind: "title", label: "Rejected" },
            { kind: "add", id: "x", label: "X", scene },
          ],
        },
        "",
      ),
      false,
    );
    assert.equal(store.snapshot().drawing.title, "Untitled sheet");
  }
});
test("arbitrary vector groups persist, edit, undo and send only the selected scene", () => {
  const store = new Blueprint();
  const scene = sceneSchema.parse([
    [
      "spin",
      100,
      100,
      180,
      [
        [
          "polygon",
          [
            [0, 0],
            [10, 12],
            [15, 3],
          ],
        ],
        ["circle", 20, 30, 2],
      ],
    ],
    ["move", 15, 20, [["box", 20, 21, 12, 17]]],
    ["dim", 1, 2, 3, 4, "Length"],
  ]);
  for (const id of ["a", "b"])
    assert(store.apply([{ kind: "add", id, label: "Link", scene }]));
  assert.equal(store.snapshot().selected, "b");
  assert.equal(store.context().steps.filter((s) => s.scene).length, 1);
  assert(store.apply([{ kind: "edit", id: "b", label: "New name" }]));
  assert.deepEqual(store.snapshot().drawing.steps[1].scene, scene);
  assert(store.apply([{ kind: "undo" }]));
  const restored = new Blueprint();
  restored.restore(JSON.parse(JSON.stringify(store.serialize())));
  assert.deepEqual(restored.snapshot().drawing.steps[1].scene, scene);
  assert.equal(restored.snapshot().drawing.steps[1].label, "Link");
  assert(Buffer.byteLength(JSON.stringify(store.context())) < 8192);
});

test("a generated drive opens in scroll view without autoplay, except in live tutor", () => {
  const store = new Blueprint();
  const op = {
    kind: "add",
    id: "speed",
    label: "Gear train",
    note: "Check speed",
    scene: [
      ["gear", "driver", 200, 160, 20, 3, 1],
      ["mesh", "driven", "driver", 60, 0],
    ],
  };
  assert(
    store.receive({ token: store.context().token, operations: [op] }, "Power"),
  );
  assert.equal(store.snapshot().presentation?.kind, "playback");
  assert(!store.snapshot().presentation?.play);
  const lesson = new Blueprint();
  assert.equal(
    lesson.receiveLesson(
      { token: lesson.context().token, operations: [op] },
      op.note,
    ),
    "accepted",
  );
  assert.equal(lesson.snapshot().presentation, null);
});
test("annotation batches are atomic, named, bounded and survive recovery independently of geometry", () => {
  const doc = new Blueprint();
  const issue = (operations: unknown[]) =>
    doc.receive({ token: doc.context().token, operations }, "OK");
  assert(
    issue([
      {
        kind: "add",
        id: "fan",
        label: "Fan",
        scene: [["spin", 180, 200, 60, [["line", 180, 200, 220, 120]]]],
      },
    ]),
  );
  const base = doc.snapshot().drawing.steps[0].scene;
  const write = { kind: "mark", part: "title", shape: ["text", 50, 60, "12°"] };
  assert(
    issue([
      write,
      { kind: "mark", part: "arrow", shape: ["arrow", 150, 30, 200, 180] },
    ]),
  );
  const before = doc.snapshot().drawing;
  assert(
    !issue([
      { kind: "erase", part: "title" },
      { kind: "erase", part: "unknown" },
    ]),
  );
  assert(!issue([{ kind: "wipe" }, { kind: "remove", id: "fan" }]));
  assert(!issue([{ kind: "mark", part: "bad", shape: ["script", "alert()"] }]));
  assert.equal(doc.snapshot().drawing, before);
  assert(issue([{ kind: "erase", part: "arrow" }]));
  assert.deepEqual(doc.context().board, ["title"]);
  assert.equal(doc.snapshot().drawing.steps[0].scene, base);
  const copy = new Blueprint();
  copy.restore(JSON.parse(JSON.stringify(doc.serialize())));
  assert.deepEqual(
    copy.snapshot().drawing.steps[0],
    JSON.parse(JSON.stringify(doc.snapshot().drawing.steps[0])),
  );
  assert(issue([{ kind: "wipe" }]));
  assert.equal(doc.snapshot().drawing.steps[0].scene, base);
  assert.deepEqual(doc.context().board, []);
  assert(issue([{ kind: "undo" }]));
  assert.deepEqual(doc.context().board, ["title"]);
  assert(
    issue(
      Array.from({ length: 31 }, (_, i) => ({ ...write, part: "mark" + i })),
    ),
  );
  assert(!issue([{ ...write, part: "tooMany" }]));
  assert.equal(doc.context().board?.length, 32);
  assert(Buffer.byteLength(JSON.stringify(doc.context())) < 8192);
});

test("Vox cannot forge, replace or wipe pen strokes, including on reload", () => {
  const doc = new Blueprint();
  assert(doc.apply([{ kind: "add", id: "drive", label: "Drive" }], "drive"));
  const token = doc.context().token;
  assert(
    doc.pen({
      kind: "mark",
      part: "stroke_123",
      shape: [
        "stroke",
        [
          [36.4, 15],
          [30, 20],
          [21, 45],
        ],
      ],
    }),
  );
  assert.deepEqual(doc.context().user_ink, [[21, 15, 37, 45]]);
  assert.equal(doc.context().token, token);
  const write = { kind: "mark", part: "a", shape: ["text", 50, 30, "drive"] };
  assert(doc.receive({ token, operations: [write] }, "Label"));
  const loaded = new Blueprint();
  loaded.restore(JSON.parse(JSON.stringify(doc.serialize())));
  loaded.select("drive");
  const issue = (op: unknown) =>
    loaded.receive({ token: loaded.context().token, operations: [op] }, "OK");
  assert(!issue({ ...write, part: "stroke_123" }));
  assert(!issue({ kind: "erase", part: "stroke_123" }));
  assert(
    !issue({
      kind: "mark",
      part: "fake",
      shape: [
        "stroke",
        [
          [2, 3],
          [4, 5],
        ],
      ],
    }),
  );
  assert.deepEqual(loaded.context().board, ["a"]);
  assert(issue({ kind: "wipe" }));
  assert.deepEqual(loaded.context().board, []);
  assert.deepEqual(loaded.context().user_ink, [[21, 15, 37, 45]]);
  assert(loaded.pen({ kind: "wipe" }));
  assert(!loaded.context().user_ink);
});

test("illustrations focus the updated line and retain its derivation", () => {
  const b = new Blueprint();
  const submit = (operations: unknown[]) => {
    assert(b.receive({ token: b.context().token, operations }, "OK"));
  };
  submit([
    { kind: "add", id: "q", label: "Question", math: "a=b", note: "Balance." },
    { kind: "add", id: "r", label: "Other" },
    { kind: "playback", line: 2 },
  ]);
  const old = b.snapshot().presentation;
  b.remember({ slide: { command: old, offset: 650 } });
  submit([
    {
      kind: "edit",
      id: "q",
      label: "Question",
      sketch: [
        [
          [120, 120],
          [250, 120],
        ],
      ],
    },
  ]);
  assert.notEqual(b.snapshot().presentation, old);
  assert.equal(b.snapshot().presentation?.line, 1);
  assert.equal(b.snapshot().selected, "q");
  const [q] = b.snapshot().drawing.steps;
  assert.equal(q.math, "a=b");
  assert.equal(q.note, "Balance.");
  submit([
    {
      kind: "add",
      id: "new",
      label: "Diagram",
      sketch: [
        [
          [140, 100],
          [270, 120],
        ],
      ],
    },
    { kind: "playback", ms: 3000 },
  ]);
  assert.equal(b.snapshot().presentation?.line, 3);
  submit([{ kind: "focus", line: 1 }]);
  assert.equal(b.snapshot().presentation?.line, 1);
});

test("moving sections and routes stay bounded and survive reopening", () => {
  const doc = new Blueprint();
  assert.equal(doc.context().motion_v1, true);
  const valid = [
    [["section", "engine", "intake"]],
    [["section", "cooling", "valve"]],
    [
      [
        "flow",
        "current",
        [
          [0, 0],
          [20, 300],
          [600, 320],
        ],
      ],
    ],
  ];
  assert.equal(
    doc.receive(
      {
        token: doc.context().token,
        operations: valid.map((scene, i) => ({
          kind: "add",
          id: "s" + i,
          label: "Subject",
          scene,
        })),
      },
      "",
    ),
    true,
  );
  const copy = new Blueprint();
  copy.restore(doc.serialize());
  assert.deepEqual(
    copy.snapshot().drawing.steps.map((s) => s.scene),
    valid,
  );
  for (const scene of [
    [["section", "engine", "valve"]],
    [
      ["section", "cooling", "all"],
      ["circle", 20, 20, 5],
    ],
    [
      [
        "flow",
        "air",
        [
          [50, 2],
          [50, 2],
        ],
      ],
    ],
    [
      [
        "flow",
        "heat",
        [
          [0, 0],
          [700, 0],
        ],
      ],
    ],
    [["flow", "current", [[0, 0]]]],
    [
      [
        "flow",
        "svg",
        [
          [0, 0],
          [600, 0],
        ],
      ],
    ],
  ])
    assert.equal(sceneSchema.safeParse(scene).success, false);
});
