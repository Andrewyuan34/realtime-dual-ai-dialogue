import { describe, expect, it } from "vitest";
import { RollingBufferController } from "../../src/buffer/rolling-buffer-controller.js";

describe("RollingBufferController", () => {
  it("does not start playback below the 8 second startup threshold", () => {
    const controller = new RollingBufferController();

    expect(
      controller.observe({ playableSeconds: 7.99, remainingBeats: 4, bridgeAvailable: true })
    ).not.toContain("START_PLAYBACK");
  });

  it("starts playback once and requests replenishment below the 18 second low watermark", () => {
    const controller = new RollingBufferController();

    expect(
      controller.observe({ playableSeconds: 12, remainingBeats: 3, bridgeAvailable: true })
    ).toEqual(["START_PLAYBACK", "REQUEST_NEXT_BATCH"]);

    expect(
      controller.observe({ playableSeconds: 11, remainingBeats: 3, bridgeAvailable: true })
    ).toEqual([]);
  });

  it("requests the next batch when only two beats remain even above 18 seconds", () => {
    const controller = new RollingBufferController();

    expect(
      controller.observe({ playableSeconds: 25, remainingBeats: 2, bridgeAvailable: false })
    ).toContain("REQUEST_NEXT_BATCH");
  });

  it("activates an emergency bridge exactly once below the 6 second danger watermark", () => {
    const controller = new RollingBufferController();
    controller.observe({ playableSeconds: 10, remainingBeats: 3, bridgeAvailable: true });

    expect(
      controller.observe({ playableSeconds: 5.9, remainingBeats: 1, bridgeAvailable: true })
    ).toEqual(["ACTIVATE_BRIDGE"]);
    expect(
      controller.observe({ playableSeconds: 4, remainingBeats: 1, bridgeAvailable: true })
    ).toEqual([]);
  });

  it("never requests more future content at the 60 second maximum", () => {
    const controller = new RollingBufferController();

    expect(
      controller.observe({ playableSeconds: 60, remainingBeats: 2, bridgeAvailable: true })
    ).not.toContain("REQUEST_NEXT_BATCH");
  });

  it("can request a later batch after the previous request completes", () => {
    const controller = new RollingBufferController();
    controller.observe({ playableSeconds: 12, remainingBeats: 3, bridgeAvailable: false });
    controller.batchCompleted();

    expect(
      controller.observe({ playableSeconds: 17, remainingBeats: 3, bridgeAvailable: false })
    ).toEqual(["REQUEST_NEXT_BATCH"]);
  });
});
