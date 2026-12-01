// displayMapping.js - Map MediaPipe normalised landmarks onto the canvas as the user SEES them.
//
// The camera <video> is drawn with two CSS transforms the landmarks do not know about:
//   1. `object-fit: cover`: the frame is scaled to fill the container and the overflow is cropped
//      equally on both sides. A landmark at normalised x therefore lands at
//      x * displayedWidth - offsetX, not at x * containerWidth.
//   2. `transform: scaleX(-1)`: the picture is mirrored (selfie view). The overlay canvas is not
//      mirrored, so without this a raised left hand is drawn on the right.
// Skipping either one gives a constant offset between the drawn overlay and the real limb.

/**
 * Build a mapping from normalised frame coordinates to canvas CSS pixels.
 *
 * @param {Object} o
 * @param {number} o.cssW   container width in CSS px (= canvas CSS width)
 * @param {number} o.cssH   container height in CSS px
 * @param {number} o.videoW intrinsic video width (videoWidth), 0 if unknown
 * @param {number} o.videoH intrinsic video height (videoHeight), 0 if unknown
 * @param {boolean} [o.mirror=true] the video is drawn mirrored (scaleX(-1))
 * @returns {{ map: (nx: number, ny: number) => {x: number, y: number}, dispW: number, dispH: number, offX: number, offY: number }}
 */
export function createDisplayMapping({ cssW, cssH, videoW, videoH, mirror = true }) {
  if (!(videoW > 0) || !(videoH > 0) || !(cssW > 0) || !(cssH > 0)) {
    // Video size not known yet: no crop correction possible, only the mirror.
    return {
      map: (nx, ny) => ({ x: mirror ? cssW * (1 - nx) : cssW * nx, y: cssH * ny }),
      dispW: cssW,
      dispH: cssH,
      offX: 0,
      offY: 0,
    };
  }

  const scale = Math.max(cssW / videoW, cssH / videoH); // object-fit: cover
  const dispW = videoW * scale;
  const dispH = videoH * scale;
  const offX = (dispW - cssW) / 2;
  const offY = (dispH - cssH) / 2;

  return {
    map: (nx, ny) => {
      const x = nx * dispW - offX;
      const y = ny * dispH - offY;
      return { x: mirror ? cssW - x : x, y };
    },
    dispW,
    dispH,
    offX,
    offY,
  };
}

/**
 * Return a copy of a MediaPipe pose array with x/y replaced by canvas pixels.
 * Visibility is preserved. Original normalised values are kept as normX/normY.
 */
export function mapPoseToDisplay(pl, mapping) {
  if (!Array.isArray(pl)) return null;
  return pl.map((p) => {
    if (!p || typeof p.x !== "number" || typeof p.y !== "number") return p ?? null;
    const q = mapping.map(p.x, p.y);
    return { x: q.x, y: q.y, visibility: p.visibility, normX: p.x, normY: p.y };
  });
}
