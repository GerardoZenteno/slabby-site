/**
 * Slabby YOLO11n Multi-Hold Engine — Pure ES Module (Browser + Node.js)
 * Decodes Ultralytics YOLO11n ONNX outputs ([1, 4+C, 8400] or [1, 8400, 4+C])
 * to detect 2, 3, or up to 12+ climbing holds simultaneously with zero API calls.
 */

export function computeLetterbox(srcWidth, srcHeight, targetSize = 640) {
  const scale = Math.min(targetSize / srcWidth, targetSize / srcHeight);
  const newWidth = Math.round(srcWidth * scale);
  const newHeight = Math.round(srcHeight * scale);
  const padX = Math.floor((targetSize - newWidth) / 2);
  const padY = Math.floor((targetSize - newHeight) / 2);
  return { scale, newWidth, newHeight, padX, padY, targetSize, srcWidth, srcHeight };
}

/**
 * Converts an RGBA buffer into a YOLO11n letterboxed Float32 NCHW tensor [1, 3, S, S] in [0, 1].
 */
export function rgbaToYoloNchw(rgba, srcWidth, srcHeight, targetSize = 640) {
  const lb = computeLetterbox(srcWidth, srcHeight, targetSize);
  const plane = targetSize * targetSize;
  const tensor = new Float32Array(3 * plane);
  const padVal = 114 / 255;
  tensor.fill(padVal);

  for (let y = 0; y < lb.newHeight; y++) {
    const sy = Math.min(srcHeight - 1, Math.floor((y + 0.5) / lb.scale));
    const dy = y + lb.padY;
    for (let x = 0; x < lb.newWidth; x++) {
      const sx = Math.min(srcWidth - 1, Math.floor((x + 0.5) / lb.scale));
      const dx = x + lb.padX;
      const srcIdx = (sy * srcWidth + sx) * 4;
      const dstIdx = dy * targetSize + dx;

      tensor[dstIdx] = rgba[srcIdx] / 255;
      tensor[plane + dstIdx] = rgba[srcIdx + 1] / 255;
      tensor[2 * plane + dstIdx] = rgba[srcIdx + 2] / 255;
    }
  }

  return { tensor, letterbox: lb };
}

export function computeIoU(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const inter = interW * interH;
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

export function nonMaxSuppression(detections, iouThreshold = 0.45, maxDetections = 12) {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept = [];

  for (const cand of sorted) {
    let suppressed = false;
    for (const prev of kept) {
      // Class-agnostic NMS avoids double-labeling the exact same physical hold
      if (computeIoU(cand.bbox, prev.bbox) > iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) {
      kept.push(cand);
      if (kept.length >= maxDetections) break;
    }
  }
  return kept;
}

/**
 * Decodes Ultralytics YOLO11n output tensor into normalized multi-hold detections.
 * Supports both [1, 4+C, N] (standard ONNX) and [1, N, 4+C] (transposed).
 */
export function decodeYoloOutput(outputData, dims, letterbox, holdsDb, options = {}) {
  const cfg = holdsDb.model_config || {};
  const confThresh = options.confidenceThreshold ?? cfg.confidence_threshold ?? 0.32;
  const iouThresh = options.iouThreshold ?? cfg.iou_threshold ?? 0.45;
  const maxDets = options.maxDetections ?? cfg.max_detections ?? 12;

  const activeCategories = new Set(holdsDb.active_categories || ["hold"]);
  const byYoloId = new Map();
  for (const item of holdsDb.items || []) {
    if (item.enabled && activeCategories.has(item.category) && typeof item.yolo_class_id === "number") {
      byYoloId.set(item.yolo_class_id, item);
    }
  }

  // Determine layout: [1, channels, anchors] vs [1, anchors, channels]
  const d1 = dims.length === 3 ? dims[1] : dims[0];
  const d2 = dims.length === 3 ? dims[2] : dims[1];
  const expectedChannels = 4 + byYoloId.size;
  const channelsFirst =
    d1 === expectedChannels && d2 !== expectedChannels
      ? true
      : d2 === expectedChannels && d1 !== expectedChannels
        ? false
        : d1 < d2;
  const channels = channelsFirst ? d1 : d2;
  const anchors = channelsFirst ? d2 : d1;
  const numClasses = channels - 4;

  const read = (c, a) => (channelsFirst ? outputData[c * anchors + a] : outputData[a * channels + c]);

  const rawDets = [];
  for (let a = 0; a < anchors; a++) {
    let bestClass = -1;
    let bestScore = confThresh;
    for (let c = 0; c < numClasses; c++) {
      const score = read(4 + c, a);
      if (score >= bestScore) {
        bestScore = score;
        bestClass = c;
      }
    }
    if (bestClass < 0) continue;

    const item = byYoloId.get(bestClass);
    if (!item) continue;

    let cx = read(0, a);
    let cy = read(1, a);
    let bw = read(2, a);
    let bh = read(3, a);

    // Handle either pixel [0..640] or normalized [0..1] box coordinates automatically
    if (cx <= 1.5 && cy <= 1.5 && bw <= 1.5 && bh <= 1.5) {
      cx *= letterbox.targetSize;
      cy *= letterbox.targetSize;
      bw *= letterbox.targetSize;
      bh *= letterbox.targetSize;
    }

    const x0Input = cx - bw / 2;
    const y0Input = cy - bh / 2;
    const x1Input = cx + bw / 2;
    const y1Input = cy + bh / 2;

    // Undo letterbox padding & scale back into original normalized [0, 1] image coords
    const x0 = Math.max(0, Math.min(1, (x0Input - letterbox.padX) / letterbox.newWidth));
    const y0 = Math.max(0, Math.min(1, (y0Input - letterbox.padY) / letterbox.newHeight));
    const x1 = Math.max(0, Math.min(1, (x1Input - letterbox.padX) / letterbox.newWidth));
    const y1 = Math.max(0, Math.min(1, (y1Input - letterbox.padY) / letterbox.newHeight));

    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 0.015 || h < 0.015) continue;

    rawDets.push({
      classId: bestClass,
      id: item.id,
      confidence: bestScore,
      bbox: { x: x0, y: y0, w, h },
      item,
    });
  }

  return nonMaxSuppression(rawDets, iouThresh, maxDets);
}

/**
 * Multi-object IoU tracker + EMA box smoother so 2–12+ live AR boxes stay stable across frames.
 */
export class MultiHoldTracker {
  constructor({ alpha = 0.45, matchIou = 0.3, maxMissed = 2 } = {}) {
    this.alpha = alpha;
    this.matchIou = matchIou;
    this.maxMissed = maxMissed;
    this.nextTrackId = 1;
    this.tracks = [];
  }

  reset() {
    this.tracks = [];
    this.nextTrackId = 1;
  }

  update(detections) {
    const usedTracks = new Set();
    const updated = [];

    for (const det of detections) {
      let bestTrack = null;
      let bestIou = this.matchIou;
      for (const tr of this.tracks) {
        if (usedTracks.has(tr.trackId)) continue;
        const iou = computeIoU(det.bbox, tr.bbox);
        if (iou >= bestIou) {
          bestIou = iou;
          bestTrack = tr;
        }
      }

      if (bestTrack) {
        usedTracks.add(bestTrack.trackId);
        const a = this.alpha;
        const smoothedBox = {
          x: a * det.bbox.x + (1 - a) * bestTrack.bbox.x,
          y: a * det.bbox.y + (1 - a) * bestTrack.bbox.y,
          w: a * det.bbox.w + (1 - a) * bestTrack.bbox.w,
          h: a * det.bbox.h + (1 - a) * bestTrack.bbox.h,
        };
        const nextConf = a * det.confidence + (1 - a) * bestTrack.confidence;
        updated.push({
          ...det,
          trackId: bestTrack.trackId,
          bbox: smoothedBox,
          confidence: nextConf,
          missed: 0,
        });
      } else {
        updated.push({
          ...det,
          trackId: this.nextTrackId++,
          missed: 0,
        });
      }
    }

    // Keep recently seen holds for up to maxMissed frames to prevent AR blink
    for (const tr of this.tracks) {
      if (!usedTracks.has(tr.trackId) && tr.missed < this.maxMissed) {
        updated.push({ ...tr, missed: tr.missed + 1, confidence: tr.confidence * 0.9 });
      }
    }

    this.tracks = updated.sort((a, b) => b.confidence - a.confidence);
    return this.tracks;
  }
}
