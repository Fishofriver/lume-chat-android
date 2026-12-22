export type ZoomPoint = { x: number; y: number };
export type ImageView = ZoomPoint & { scale: number };
export type ZoomBounds = {
  viewportWidth: number;
  viewportHeight: number;
  imageWidth: number;
  imageHeight: number;
};

export const FIT_IMAGE_VIEW: ImageView = { x: 0, y: 0, scale: 1 };
export const MAX_IMAGE_SCALE = 5;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function constrainImageView(view: ImageView, bounds: ZoomBounds): ImageView {
  const horizontal = Math.max(0, (bounds.imageWidth * view.scale - bounds.viewportWidth) / 2);
  const vertical = Math.max(0, (bounds.imageHeight * view.scale - bounds.viewportHeight) / 2);
  return {
    scale: view.scale,
    x: horizontal === 0 ? 0 : clamp(view.x, -horizontal, horizontal),
    y: vertical === 0 ? 0 : clamp(view.y, -vertical, vertical),
  };
}

/** The image location under the old focal point stays under the new one. */
export function zoomImageView(
  view: ImageView,
  requestedScale: number,
  from: ZoomPoint,
  to: ZoomPoint,
  bounds: ZoomBounds,
): ImageView {
  const scale = clamp(requestedScale, 1, MAX_IMAGE_SCALE);
  const ratio = scale / view.scale;
  return constrainImageView({
    scale,
    x: to.x - (from.x - view.x) * ratio,
    y: to.y - (from.y - view.y) * ratio,
  }, bounds);
}
