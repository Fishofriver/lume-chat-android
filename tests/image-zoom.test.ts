import { describe, expect, it } from "vitest";

import { constrainImageView, FIT_IMAGE_VIEW, zoomImageView } from "@/lib/image-zoom";

const bounds = { viewportWidth: 300, viewportHeight: 500, imageWidth: 300, imageHeight: 250 };
const center = { x: 0, y: 0 };

describe("image preview geometry", () => {
  it("holds the focal point during a pinch and follows its movement", () => {
    expect(zoomImageView(FIT_IMAGE_VIEW, 3, { x: 60, y: 30 }, { x: 75, y: 20 }, bounds))
      .toEqual({ scale: 3, x: -105, y: -70 });
  });

  it("limits panning to the actual image bounds", () => {
    expect(constrainImageView({ scale: 2, x: 600, y: -50 }, bounds))
      .toEqual({ scale: 2, x: 150, y: 0 });
  });

  it("limits scale, recenters at fit and adapts when the viewport changes", () => {
    expect(zoomImageView(FIT_IMAGE_VIEW, 9, center, center, bounds).scale).toBe(5);
    expect(zoomImageView({ scale: 2, x: 45, y: 0 }, 0.5, center, center, bounds))
      .toEqual(FIT_IMAGE_VIEW);
    expect(constrainImageView({ scale: 2, x: 140, y: -50 }, { ...bounds, viewportWidth: 580 }))
      .toEqual({ scale: 2, x: 10, y: 0 });
  });
});
