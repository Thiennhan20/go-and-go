import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatAccuracyBadge,
  formatAccuracyWarning,
  isValidCoords,
  pickMoreAccuratePosition,
  requestBestPosition,
} from "../src/lib/client/geolocation-core.ts";

function makePos(lat, lng, accuracy) {
  return {
    coords: {
      latitude: lat,
      longitude: lng,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON() {
        return this;
      },
    },
    timestamp: Date.now(),
    toJSON() {
      return this;
    },
  };
}

describe("geolocation-core accuracy helpers", () => {
  it("validates finite coordinate ranges", () => {
    assert.equal(isValidCoords(10.7769, 106.7009), true);
    assert.equal(isValidCoords(91, 106.7), false);
    assert.equal(isValidCoords(10.7, -181), false);
    assert.equal(isValidCoords(Number.NaN, 106.7), false);
    assert.equal(isValidCoords("10.7", 106.7), false);
  });

  it("picks the sample with smaller accuracy radius", () => {
    const coarse = { ok: true, lat: 10.7, lng: 106.7, accuracy: 250 };
    const accurate = { ok: true, lat: 10.7769, lng: 106.7009, accuracy: 18 };
    const unknown = { ok: true, lat: 10.8, lng: 106.8, accuracy: null };

    assert.deepEqual(pickMoreAccuratePosition(null, coarse), coarse);
    assert.deepEqual(pickMoreAccuratePosition(coarse, accurate), accurate);
    assert.deepEqual(pickMoreAccuratePosition(accurate, coarse), accurate);
    assert.deepEqual(pickMoreAccuratePosition(accurate, unknown), accurate);
    assert.deepEqual(pickMoreAccuratePosition(unknown, coarse), coarse);
  });

  it("formats accuracy badges and low-accuracy warnings", () => {
    assert.equal(formatAccuracyBadge(18.4), "±18m");
    assert.equal(formatAccuracyBadge(1460), "±1.5 km");
    assert.equal(formatAccuracyBadge(null), null);

    assert.equal(formatAccuracyWarning(null), null);
    assert.equal(formatAccuracyWarning(80), null);
    assert.equal(formatAccuracyWarning(100), null);
    assert.match(formatAccuracyWarning(240), /~240m/);
    assert.match(formatAccuracyWarning(2400), /~2\.4 km/);
  });
});

describe("requestBestPosition", () => {
  it("stops immediately when a high-accuracy sample <= 25m arrives", async () => {
    let cleared = 0;
    const geo = {
      getCurrentPosition() {
        throw new Error("Should not call getCurrentPosition fallback");
      },
      watchPosition(onSuccess, _onError, options) {
        assert.equal(options?.enableHighAccuracy, true);
        assert.equal(options?.maximumAge, 0);
        queueMicrotask(() => {
          onSuccess(makePos(10.7, 106.7, 120));
          onSuccess(makePos(10.7769, 106.7009, 15));
        });
        return 7;
      },
      clearWatch(id) {
        assert.equal(id, 7);
        cleared += 1;
      },
    };

    const outcome = await requestBestPosition(geo, {
      settleMs: 500,
      maxWaitMs: 1000,
    });
    assert.deepEqual(outcome, { ok: true, lat: 10.7769, lng: 106.7009, accuracy: 15 });
    assert.equal(cleared, 1);
  });

  it("refines coarse sample during settle window and returns the best one", async () => {
    let cleared = 0;
    const geo = {
      getCurrentPosition() {
        throw new Error("Should not call getCurrentPosition fallback");
      },
      watchPosition(onSuccess) {
        setTimeout(() => onSuccess(makePos(10.7, 106.7, 180)), 10);
        setTimeout(() => onSuccess(makePos(10.77, 106.71, 60)), 30);
        setTimeout(() => onSuccess(makePos(10.78, 106.72, 220)), 45);
        return 11;
      },
      clearWatch() {
        cleared += 1;
      },
    };

    const outcome = await requestBestPosition(geo, {
      settleMs: 80,
      maxWaitMs: 400,
    });
    assert.deepEqual(outcome, { ok: true, lat: 10.77, lng: 106.71, accuracy: 60 });
    assert.equal(cleared, 1);
  });

  it("returns denied immediately without fallback on PERMISSION_DENIED", async () => {
    let fallbackCalled = false;
    const geo = {
      getCurrentPosition() {
        fallbackCalled = true;
      },
      watchPosition(_onSuccess, onError) {
        queueMicrotask(() => onError?.({ code: 1, message: "denied" }));
        return 3;
      },
      clearWatch() {},
    };

    const outcome = await requestBestPosition(geo, { settleMs: 100, maxWaitMs: 300 });
    assert.deepEqual(outcome, { ok: false, reason: "denied" });
    assert.equal(fallbackCalled, false);
  });

  it("falls back once with maximumAge: 0 when watchPosition times out", async () => {
    let fallbackOptions = null;
    const geo = {
      getCurrentPosition(onSuccess, _onError, options) {
        fallbackOptions = options;
        onSuccess(makePos(10.75, 106.68, 350));
      },
      watchPosition() {
        return 9;
      },
      clearWatch() {},
    };

    const outcome = await requestBestPosition(geo, {
      settleMs: 40,
      maxWaitMs: 60,
      fallbackTimeoutMs: 100,
    });
    assert.deepEqual(outcome, { ok: true, lat: 10.75, lng: 106.68, accuracy: 350 });
    assert.equal(fallbackOptions?.enableHighAccuracy, false);
    assert.equal(fallbackOptions?.maximumAge, 0);
  });

  it("clears watch and stops cleanly when aborted", async () => {
    let cleared = 0;
    const controller = new AbortController();
    const geo = {
      getCurrentPosition() {
        throw new Error("Should not fall back after abort");
      },
      watchPosition() {
        return 5;
      },
      clearWatch() {
        cleared += 1;
      },
    };

    const promise = requestBestPosition(geo, {
      settleMs: 500,
      maxWaitMs: 1000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 20);
    const outcome = await promise;
    assert.deepEqual(outcome, { ok: false, reason: "unavailable" });
    assert.equal(cleared, 1);
  });
});

