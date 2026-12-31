import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCameraConstraints,
  classifyCameraError,
  getCameraErrorMessage,
  pickNextDeviceId,
  resolveCameraCapabilities,
} from "../src/lib/client/camera-core.ts";

describe("camera-core error helpers", () => {
  it("classifies standard WebRTC error names accurately", () => {
    assert.equal(classifyCameraError({ name: "NotAllowedError" }), "denied");
    assert.equal(classifyCameraError({ name: "PermissionDeniedError" }), "denied");
    assert.equal(classifyCameraError({ name: "NotFoundError" }), "not_found");
    assert.equal(classifyCameraError({ name: "NotReadableError" }), "busy");
    assert.equal(classifyCameraError({ name: "TrackStartError" }), "busy");
    assert.equal(classifyCameraError({ name: "SomeOtherError" }), "unknown");
    assert.equal(classifyCameraError(null), "unknown");
  });

  it("returns clear Vietnamese messages for all error kinds", () => {
    for (const kind of ["unsupported", "insecure", "denied", "not_found", "busy", "unknown"]) {
      const msg = getCameraErrorMessage(kind);
      assert.equal(typeof msg, "string");
      assert.ok(msg.length > 10);
    }
  });
});

describe("camera-core capability detection", () => {
  it("disables camera switch and defaults to user facing on 1-camera devices", () => {
    const caps = resolveCameraCapabilities(
      [{ deviceId: "cam-1", label: "Integrated Webcam" }],
      null,
      "environment",
    );
    assert.equal(caps.videoDeviceCount, 1);
    assert.equal(caps.canSwitchCamera, false);
    assert.equal(caps.resolvedFacing, "user");
  });

  it("enables camera switch on devices with 2+ distinct cameras and deduplicates ids", () => {
    const caps = resolveCameraCapabilities(
      [
        { deviceId: "front", label: "Front Camera" },
        { deviceId: "front", label: "Front Camera" },
        { deviceId: "back", label: "Back Camera" },
      ],
      "environment",
      "user",
    );
    assert.equal(caps.videoDeviceCount, 2);
    assert.equal(caps.canSwitchCamera, true);
    assert.equal(caps.resolvedFacing, "environment");
  });

  it("picks front/back device by label heuristic and falls back to round-robin", () => {
    const labeled = [
      { deviceId: "d1", label: "Camera Back Wide" },
      { deviceId: "d2", label: "Camera Front Selfie" },
    ];
    assert.equal(pickNextDeviceId(labeled, "d1", "user"), "d2");
    assert.equal(pickNextDeviceId(labeled, "d2", "environment"), "d1");

    const unlabeled = [
      { deviceId: "u1", label: "" },
      { deviceId: "u2", label: "" },
    ];
    assert.equal(pickNextDeviceId(unlabeled, "u1", "user"), "u2");
    assert.equal(pickNextDeviceId(unlabeled, "u2", "environment"), "u1");
    assert.equal(pickNextDeviceId([{ deviceId: "only", label: "" }], "only", "user"), null);
  });

  it("builds ideal, exact facingMode, and exact deviceId constraints", () => {
    assert.deepEqual(buildCameraConstraints("environment"), {
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    assert.deepEqual(buildCameraConstraints("user", { exactFacing: true }), {
      audio: false,
      video: {
        facingMode: { exact: "user" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    assert.deepEqual(buildCameraConstraints("environment", { deviceId: "cam-2" }), {
      audio: false,
      video: {
        deviceId: { exact: "cam-2" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
  });
});

