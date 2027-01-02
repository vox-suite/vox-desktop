import { test } from "node:test";
import assert from "node:assert/strict";
import { homeGreeting } from "../src/features/home/greeting.ts";
import {
  airborne,
  flightTrail,
  projectFlight,
  trackFlights,
} from "../src/features/home/flights.ts";

test("Home greetings stay stable on re-entry and rotate across days and midnight", () => {
  let previous = "";
  for (let day = 1; day <= 31; day++) {
    const today = new Set<string>();
    for (let hour = 0; hour < 24; hour += 3) {
      const now = new Date(2027, 0, day, hour);
      const line = homeGreeting(now, "  Rahul B  ");
      assert.equal(
        line,
        homeGreeting(new Date(2027, 0, day, hour + 2, 59), "Rahul"),
      );
      assert.equal(line, homeGreeting(now, "  ") + ", Rahul");
      assert.notEqual(line, previous);
      assert.notEqual(
        line,
        homeGreeting(new Date(2027, 0, day + 1, hour), "Rahul"),
      );
      previous = line;
      today.add(line);
    }
    assert.equal(today.size, 8);
  }
});

const fix = {
  hex: "123abc",
  flight: "TEST101  ",
  lat: 0,
  lon: 0,
  gs: 360,
  track: 90,
  seen_pos: 0,
  alt_baro: 25000,
};
const now = Date.now();
test("Home accepts fresh airborne fixes and rejects stale snapshots", () => {
  const planes = airborne(
    {
      now,
      ac: [
        fix,
        { ...fix, alt_baro: "ground" },
        { ...fix, lat: 95 },
        { ...fix, seen_pos: 40 },
      ],
    },
    now,
  );
  assert.equal(planes.length, 1);
  assert.equal(planes[0].name, "TEST101");
  assert.throws(() => airborne({ now, ac: [fix] }, now + 60000));
});

test("Aircraft cross only the visible view, expire, and respect reduced motion", () => {
  const [plane] = airborne({ now, ac: [fix] }, now);
  const project = ([lng, lat]: number[]) => ({
    x: lng * 6000 - 50,
    y: 50 - lat * 6000,
  });
  const at = (seconds: number, animate = true) =>
    projectFlight(plane, now + 1000 * seconds, animate, project, 100, 100);
  assert.equal(at(0), undefined);
  assert.equal(at(10, false), undefined);
  assert.ok(Math.abs(at(10)!.x - 50) < 0.01);
  assert.equal(at(10)?.angle, Math.PI / 2);
  assert.equal(at(20), undefined);
  assert.equal(
    projectFlight(
      plane,
      now + 46000,
      false,
      () => ({ x: 10, y: 10 }),
      100,
      100,
    ),
    undefined,
  );
});

test("Flight dots follow the projected track, including turns, with a short estimated start", () => {
  const [plane] = airborne({ now, ac: [fix] }, now);
  const [first] = trackFlights([plane], []);
  const project = ([lng, lat]: number[]) => ({ x: lng * 6000, y: -lat * 6000 });
  const center = { x: 0, y: 0 };
  const dots = flightTrail(first, center, 40, project);
  assert.equal(dots.length, 13);
  assert.ok(dots.every(({ x, y }) => x < -20 && Math.abs(y) < 1e-6));
  const rotated = flightTrail(first, center, 40, ([lng, lat]) => ({
    x: lat * 6000,
    y: lng * 6000,
  }));
  assert.ok(rotated.every(({ x, y }) => y < -20 && Math.abs(x) < 1e-6));
  const [second] = trackFlights(
    [{ ...plane, lng: 0.01, time: now + 30000 }],
    [first],
  );
  const [third] = trackFlights(
    [{ ...plane, lng: 0.01, lat: 0.01, time: now + 60000 }],
    [second],
  );
  const turn = flightTrail(third, project([0.01, 0.01]), 40, project);
  assert.ok(turn.some((p) => p.x === 60 && p.y < 0));
  assert.ok(turn.some((p) => p.x < 60 && p.y === 0));
  assert.deepEqual(
    flightTrail({ ...first, speed: 0 }, center, 40, project),
    [],
  );
});

test("Trails reset after a gap and keep at most three distinct fixes per aircraft", () => {
  const [plane] = airborne({ now, ac: [fix] }, now);
  let tracked = trackFlights([plane], []);
  for (let i = 1; i <= 6; i++) {
    tracked = trackFlights([{ ...plane, time: now + i * 30000 }], tracked);
  }
  assert.equal(tracked[0].history.length, 3);
  assert.deepEqual(
    trackFlights(tracked, tracked)[0].history,
    tracked[0].history,
  );
  assert.deepEqual(
    trackFlights([{ ...plane, time: now + 255000 }], tracked)[0].history,
    [],
  );
  assert.deepEqual(
    trackFlights([{ ...plane, id: "other", time: now + 210000 }], tracked)[0]
      .history,
    [],
  );
  assert.deepEqual(trackFlights([], tracked), []);
});

test("Aircraft without callsigns never send their hex ID as a route lookup", () => {
  const [noCall, noTrack, onHold] = airborne(
    {
      now,
      ac: [
        { ...fix, flight: " ", gs: undefined },
        { ...fix, flight: "baw117  ", track: undefined, gs: 219 },
        { ...fix, flight: "BAD/PATH", gs: 0 },
      ],
    },
    now,
  );
  assert.equal(noCall.callsign, null);
  assert.equal(noCall.name, fix.hex.toUpperCase());
  assert.equal(noCall.groundSpeed, null);
  assert.equal(noTrack.callsign, "BAW117");
  assert.equal(noTrack.groundSpeed, 219);
  assert.equal(noTrack.speed, 0);
  assert.equal(onHold.callsign, null);
  assert.equal(onHold.groundSpeed, 0);
});
