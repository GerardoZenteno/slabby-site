/**
 * Slabby Offline Multi-Hold YOLO11n Detector — slabby.co Web Controller
 *
 * Zero-Rewrite Model Upgrade Contract:
 *   To upgrade to v2/v3 or enable Phase-2 climbing gear, replace ONLY:
 *     - /assets/tools/hold-detector/holds_db.json
 *     - /assets/tools/hold-detector/slabby_holds_yolo11n.onnx
 *   and bump MODEL_VERSION below.
 */

const MODEL_VERSION = '1.0';
const ASSET_BASE = '/assets/tools/hold-detector';
const POSTPROCESS_URL = `${ASSET_BASE}/yolo_postprocess.js?v=${MODEL_VERSION}`;
const DB_URL = `${ASSET_BASE}/holds_db.json?v=${MODEL_VERSION}`;
const MODEL_URL = `${ASSET_BASE}/slabby_holds_yolo11n.onnx?v=${MODEL_VERSION}`;
const ORT_CDN_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
const ORT_SCRIPT_URL = `${ORT_CDN_BASE}ort.min.js`;

const isEs = (document.documentElement.lang || 'en').toLowerCase().startsWith('es');

const COPY = isEs
  ? {
      idle: 'Modelo listo para cargar bajo demanda (~10.6 MB, 100% offline en tu navegador).',
      loadingRuntime: 'Cargando motor ONNX Runtime Web...',
      loadingModel: 'Descargando modelo YOLO11n (~10.6 MB, queda en caché)...',
      ready: (ep) => `Listo · Ejecutando 100% offline en tu dispositivo (${ep})`,
      analyzingPhoto: 'Analizando todas las presas de la foto...',
      cameraStarting: 'Solicitando acceso a la cámara...',
      cameraRunning: (count, ms, ep) =>
        `AR en vivo (${ep}) · ${count} ${count === 1 ? 'presa' : 'presas'} · ${ms} ms`,
      cameraFrozen: 'Cuadro pausado — toca cualquier presa para leer su técnica.',
      cameraDenied:
        'No pudimos abrir la cámara. Revisa los permisos del navegador o sube una foto del muro.',
      cameraUnsupported:
        'Tu navegador no soporta cámara en vivo aquí. Sube o arrastra una foto del bloque.',
      photoDone: (count, ms) =>
        count > 0
          ? `${count} ${count === 1 ? 'presa detectada' : 'presas detectadas'} en ${ms} ms (100% local)`
          : `No se detectaron presas con este umbral (${ms} ms). Prueba bajando la sensibilidad.`,
      noHoldsHint:
        'No encontramos presas con el umbral actual. Acércate un poco más al muro o baja el deslizador de confianza.',
      errorPrefix: 'Error al cargar el detector: ',
      startCamera: 'Iniciar Cámara AR',
      stopCamera: 'Detener Cámara',
      freeze: 'Pausar Cuadro',
      resume: 'Reanudar AR',
      gripLabel: 'Agarre',
      tipLabel: 'Consejo en el muro',
      aliasesLabel: 'También llamada',
      confidenceLabel: 'Confianza',
      difficultyMap: {
        beginner: 'Principiante',
        intermediate: 'Intermedio',
        advanced: 'Avanzado',
        equipment: 'Equipamiento',
      },
      emptyStatePrompt:
        'Sube una foto de tu bloque o inicia la cámara AR para identificar presas al instante.',
    }
  : {
      idle: 'Model loads on demand (~10.6 MB, runs 100% offline inside your browser).',
      loadingRuntime: 'Loading ONNX Runtime Web engine...',
      loadingModel: 'Loading YOLO11n hold model (~10.6 MB, cached locally)...',
      ready: (ep) => `Ready · Running 100% locally on your device (${ep})`,
      analyzingPhoto: 'Scanning climbing wall for holds...',
      cameraStarting: 'Requesting camera permission...',
      cameraRunning: (count, ms, ep) =>
        `Live AR (${ep}) · ${count} ${count === 1 ? 'hold' : 'holds'} · ${ms} ms`,
      cameraFrozen: 'Frame paused — tap any detected hold below for grip cues.',
      cameraDenied:
        'Camera access was blocked or unavailable. Allow camera permissions or upload a wall photo instead.',
      cameraUnsupported:
        'Live camera is not available in this browser context. Upload or drop a climbing wall photo instead.',
      photoDone: (count, ms) =>
        count > 0
          ? `Detected ${count} ${count === 1 ? 'hold' : 'holds'} in ${ms} ms (100% offline)`
          : `No holds above threshold (${ms} ms). Try lowering the confidence slider.`,
      noHoldsHint:
        'No holds matched at this confidence threshold. Try a closer wall photo or lower the confidence slider.',
      errorPrefix: 'Detector failed to initialize: ',
      startCamera: 'Start AR Camera',
      stopCamera: 'Stop Camera',
      freeze: 'Freeze Frame',
      resume: 'Resume AR',
      gripLabel: 'Grip',
      tipLabel: 'On-the-wall tip',
      aliasesLabel: 'Also called',
      confidenceLabel: 'Confidence',
      difficultyMap: {
        beginner: 'Beginner',
        intermediate: 'Intermediate',
        advanced: 'Advanced',
        equipment: 'Equipment',
      },
      emptyStatePrompt:
        'Upload a climbing wall photo or start your live AR camera to detect holds instantly.',
    };

let postprocessMod = null;
let session = null;
let holdsDb = null;
let tracker = null;
let activeProvider = 'WASM';
let initPromise = null;
let trackedToolComplete = false;

let mediaStream = null;
let liveLoopRunning = false;
let liveFrozen = false;
let liveInferenceBusy = false;
let currentFacingMode = 'environment';
let lastPhotoImage = null;
let lastDetections = [];
let selectedIndex = -1;
let userConfidence = 0.3;

const workCanvas = document.createElement('canvas');
const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    if (window.ort) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[data-slabby-ort="true"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load onnxruntime-web')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.slabbyOrt = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load onnxruntime-web CDN script'));
    document.head.appendChild(script);
  });
}

function getElements() {
  return {
    root: document.getElementById('slabby-hold-detector-app'),
    stageWrap: document.getElementById('hd-stage-wrap'),
    placeholder: document.getElementById('hd-placeholder'),
    video: document.getElementById('hd-video'),
    canvas: document.getElementById('hd-canvas'),
    fileInput: document.getElementById('hd-file-input'),
    uploadBtn: document.getElementById('hd-upload-btn'),
    cameraBtn: document.getElementById('hd-camera-btn'),
    cameraBtnLabel: document.getElementById('hd-camera-btn-label'),
    freezeBtn: document.getElementById('hd-freeze-btn'),
    freezeBtnLabel: document.getElementById('hd-freeze-btn-label'),
    flipBtn: document.getElementById('hd-flip-btn'),
    clearBtn: document.getElementById('hd-clear-btn'),
    confRange: document.getElementById('hd-confidence-range'),
    confValue: document.getElementById('hd-confidence-value'),
    statusBadge: document.getElementById('hd-status-badge'),
    statusText: document.getElementById('hd-status-text'),
    spinner: document.getElementById('hd-spinner'),
    resultsWrap: document.getElementById('hd-results-wrap'),
    resultsCount: document.getElementById('hd-results-count'),
    resultsList: document.getElementById('hd-results-list'),
    legendGrid: document.getElementById('hd-legend-grid'),
  };
}

function setStatus(els, text, { loading = false, error = false } = {}) {
  if (els.statusText) els.statusText.textContent = text;
  if (els.spinner) els.spinner.classList.toggle('hidden', !loading);
  if (els.statusBadge) {
    els.statusBadge.classList.toggle('border-red-300', error);
    els.statusBadge.classList.toggle('bg-red-50', error);
    els.statusBadge.classList.toggle('text-red-700', error);
  }
}

function getItemName(item) {
  return isEs ? item.name_es || item.name_en : item.name_en || item.name_es;
}

function getItemGrip(item) {
  return isEs ? item.grip_type_es || item.grip_type_en : item.grip_type_en || item.grip_type_es;
}

function getItemTip(item) {
  return isEs ? item.short_tip_es || item.short_tip_en : item.short_tip_en || item.short_tip_es;
}

function getItemAliases(item) {
  const list = isEs ? item.aliases_es : item.aliases_en;
  return Array.isArray(list) ? list : [];
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fireToolCompleteOnce(mode, count) {
  if (trackedToolComplete || count <= 0) return;
  trackedToolComplete = true;
  if (typeof window.slabbyTrackToolComplete === 'function') {
    window.slabbyTrackToolComplete('yolo11n_hold_detector', `${mode}:${count}`);
  } else if (typeof window.gtag === 'function') {
    window.gtag('event', 'free_tool_complete', {
      page_path: window.location.pathname,
      page_language: document.documentElement.lang || 'en',
      tool_name: 'yolo11n_hold_detector',
      score: `${mode}:${count}`,
    });
  }
}

async function initSlabbyDetector(els) {
  if (session && holdsDb && postprocessMod) {
    return { holdsDb };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      setStatus(els, COPY.loadingRuntime, { loading: true });
      const [mod, dbRes] = await Promise.all([
        import(POSTPROCESS_URL),
        fetch(DB_URL),
        loadScriptOnce(ORT_SCRIPT_URL),
      ]);
      if (!dbRes.ok) throw new Error(`Failed to fetch holds_db.json (${dbRes.status})`);

      postprocessMod = mod;
      holdsDb = await dbRes.json();

      const cfg = holdsDb.model_config || {};
      if (typeof cfg.confidence_threshold === 'number') {
        userConfidence = cfg.confidence_threshold;
        if (els.confRange) els.confRange.value = String(Math.round(userConfidence * 100));
        if (els.confValue) els.confValue.textContent = `${Math.round(userConfidence * 100)}%`;
      }

      renderDynamicLegend(els, holdsDb);

      tracker = new postprocessMod.MultiHoldTracker({
        alpha: cfg.tracker_ema_alpha ?? 0.45,
      });

      // Mandatory GitHub Pages rule: single-threaded WASM (no COOP/COEP SharedArrayBuffer)
      window.ort.env.wasm.wasmPaths = ORT_CDN_BASE;
      window.ort.env.wasm.numThreads = 1;
      window.ort.env.wasm.simd = true;

      setStatus(els, COPY.loadingModel, { loading: true });

      const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      try {
        session = await window.ort.InferenceSession.create(MODEL_URL, {
          executionProviders: ['webgpu', 'wasm'],
        });
        activeProvider = hasWebGpu ? 'WebGPU / WASM' : 'WASM';
      } catch (_gpuErr) {
        session = await window.ort.InferenceSession.create(MODEL_URL, {
          executionProviders: ['wasm'],
        });
        activeProvider = 'WASM';
      }

      setStatus(els, COPY.ready(activeProvider));
      return { holdsDb };
    } catch (err) {
      initPromise = null;
      setStatus(els, COPY.errorPrefix + (err?.message || String(err)), { error: true });
      throw err;
    }
  })();

  return initPromise;
}

async function detectHoldsOnElement(sourceEl, srcW, srcH, { liveTracking = false } = {}) {
  const inputSize = holdsDb.model_config?.input_size || 640;
  const scale = Math.min(1, inputSize / Math.max(srcW, srcH));
  workCanvas.width = Math.max(32, Math.round(srcW * scale));
  workCanvas.height = Math.max(32, Math.round(srcH * scale));
  workCtx.drawImage(sourceEl, 0, 0, workCanvas.width, workCanvas.height);

  const imgData = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
  const { tensor, letterbox } = postprocessMod.rgbaToYoloNchw(
    imgData.data,
    workCanvas.width,
    workCanvas.height,
    inputSize
  );
  const inputTensor = new window.ort.Tensor('float32', tensor, [1, 3, inputSize, inputSize]);
  const outputs = await session.run({ [session.inputNames[0]]: inputTensor });
  const out = outputs[session.outputNames[0]];

  let detections = postprocessMod.decodeYoloOutput(out.data, out.dims, letterbox, holdsDb, {
    confidenceThreshold: userConfidence,
  });

  if (liveTracking && tracker) {
    detections = tracker.update(detections);
  }
  return detections;
}

function drawDetections(canvas, sourceEl, srcW, srcH, detections, { drawSource = true } = {}) {
  const ctx = canvas.getContext('2d');
  if (canvas.width !== srcW || canvas.height !== srcH) {
    canvas.width = srcW;
    canvas.height = srcH;
  }
  ctx.clearRect(0, 0, srcW, srcH);
  if (drawSource && sourceEl) {
    ctx.drawImage(sourceEl, 0, 0, srcW, srcH);
  }

  const baseScale = Math.max(1, Math.min(srcW, srcH) / 640);
  const lineW = Math.round(3 * baseScale);
  const fontSize = Math.max(13, Math.round(15 * baseScale));
  const padX = Math.round(8 * baseScale);
  const padY = Math.round(5 * baseScale);

  detections.forEach((det, idx) => {
    const color = det.item?.ar_color || '#4583E2';
    const x = det.bbox.x * srcW;
    const y = det.bbox.y * srcH;
    const w = det.bbox.w * srcW;
    const h = det.bbox.h * srcH;
    const isSelected = idx === selectedIndex;

    // Subtle translucent fill + crisp bounding box
    ctx.save();
    ctx.fillStyle = isSelected ? `${color}38` : `${color}1C`;
    ctx.strokeStyle = isSelected ? '#FFFFFF' : color;
    ctx.lineWidth = isSelected ? lineW + 2 : lineW;

    const r = Math.min(12 * baseScale, w / 4, h / 4);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.fill();
    ctx.stroke();

    if (isSelected) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineW;
      ctx.stroke();
    }

    // Pill label
    const pct = Math.round(det.confidence * 100);
    const label = `#${idx + 1} ${getItemName(det.item)} ${pct}%`;
    ctx.font = `700 ${fontSize}px Lexend, Montserrat, sans-serif`;
    const textW = ctx.measureText(label).width;
    const pillW = textW + padX * 2;
    const pillH = fontSize + padY * 2;
    const pillX = Math.max(4, Math.min(srcW - pillW - 4, x));
    const pillY = y - pillH - 4 >= 4 ? y - pillH - 4 : y + 4;

    ctx.fillStyle = color;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(pillX, pillY, pillW, pillH, 8 * baseScale);
    } else {
      ctx.rect(pillX, pillY, pillW, pillH);
    }
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + padX, pillY + pillH / 2 + 0.5);
    ctx.restore();
  });
}

function renderDynamicLegend(els, db) {
  if (!els.legendGrid || !db || !Array.isArray(db.items)) return;
  const activeCats = new Set(db.active_categories || ['hold']);
  const activeItems = db.items.filter((it) => it.enabled && activeCats.has(it.category));
  if (!activeItems.length) return;

  els.legendGrid.innerHTML = activeItems
    .map((item) => {
      const name = escapeHtml(getItemName(item));
      const grip = escapeHtml(getItemGrip(item));
      const tip = escapeHtml(getItemTip(item));
      const color = escapeHtml(item.ar_color || '#4583E2');
      const diff = escapeHtml(COPY.difficultyMap[item.difficulty] || item.difficulty || '');
      return `
        <div class="slabby-static-card p-4 flex flex-col gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-3.5 h-3.5 rounded-full flex-shrink-0" style="background-color:${color};"></span>
              <strong class="font-slabby-ui text-sm sm:text-base truncate">${name}</strong>
            </div>
            <span class="font-slabby-ui text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#3E5479] flex-shrink-0">${diff}</span>
          </div>
          <p class="font-slabby-ui text-xs font-semibold text-[#4583E2] !mb-0">${grip}</p>
          <p class="text-xs text-[#475569] !mb-0 leading-relaxed">${tip}</p>
        </div>
      `;
    })
    .join('');
}

function renderResultsList(els, detections) {
  if (!els.resultsWrap || !els.resultsList) return;
  els.resultsWrap.classList.remove('hidden');
  if (els.resultsCount) {
    els.resultsCount.textContent = String(detections.length);
  }

  if (!detections.length) {
    els.resultsList.innerHTML = `<div class="slabby-tip-box !my-0"><p class="!mb-0">${escapeHtml(COPY.noHoldsHint)}</p></div>`;
    return;
  }

  els.resultsList.innerHTML = detections
    .map((det, idx) => {
      const item = det.item || {};
      const color = escapeHtml(item.ar_color || '#4583E2');
      const pct = Math.round(det.confidence * 100);
      const name = escapeHtml(getItemName(item));
      const grip = escapeHtml(getItemGrip(item));
      const tip = escapeHtml(getItemTip(item));
      const aliases = getItemAliases(item).slice(0, 3).map(escapeHtml).join(', ');
      const diff = escapeHtml(COPY.difficultyMap[item.difficulty] || item.difficulty || '');
      const selectedCls = idx === selectedIndex ? 'is-selected' : '';

      return `
        <button type="button" data-det-idx="${idx}" class="slabby-tactile-card !text-left !p-4 ${selectedCls}">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-white font-slabby-ui text-xs font-extrabold flex-shrink-0" style="background-color:${color};">#${idx + 1}</span>
              <div class="min-w-0">
                <div class="font-slabby-ui text-base font-extrabold text-[#111111] leading-tight">${name}</div>
                <div class="font-slabby-ui text-xs font-semibold text-[#4583E2] mt-0.5">${escapeHtml(COPY.gripLabel)}: ${grip}</div>
              </div>
            </div>
            <div class="flex flex-col items-end gap-1 flex-shrink-0">
              <span class="font-slabby-ui text-xs font-extrabold px-2.5 py-0.5 rounded-full text-white" style="background-color:${color};">${pct}%</span>
              <span class="font-slabby-ui text-[11px] font-semibold text-[#475569]">${diff}</span>
            </div>
          </div>
          <p class="text-sm text-[#3E5479] mt-2.5 !mb-0 leading-relaxed">
            <strong>${escapeHtml(COPY.tipLabel)}:</strong> ${tip}
          </p>
          ${
            aliases
              ? `<p class="font-slabby-ui text-[11px] text-[#64748B] mt-1.5 !mb-0">${escapeHtml(COPY.aliasesLabel)}: ${aliases}</p>`
              : ''
          }
        </button>
      `;
    })
    .join('');

  els.resultsList.querySelectorAll('[data-det-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-det-idx'));
      selectedIndex = selectedIndex === idx ? -1 : idx;
      renderResultsList(els, lastDetections);
      redrawCurrentSelection(els);
    });
  });
}

function redrawCurrentSelection(els) {
  if (lastPhotoImage && !liveLoopRunning) {
    drawDetections(
      els.canvas,
      lastPhotoImage,
      lastPhotoImage.naturalWidth,
      lastPhotoImage.naturalHeight,
      lastDetections,
      { drawSource: true }
    );
  } else if (liveLoopRunning && liveFrozen && els.video.videoWidth) {
    drawDetections(
      els.canvas,
      els.video,
      els.video.videoWidth,
      els.video.videoHeight,
      lastDetections,
      { drawSource: false }
    );
  }
}

function stopCamera(els, { clearStage = false } = {}) {
  liveLoopRunning = false;
  liveFrozen = false;
  liveInferenceBusy = false;
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  if (els.video) {
    els.video.pause();
    els.video.srcObject = null;
    els.video.classList.add('hidden');
  }
  if (els.cameraBtn) {
    els.cameraBtn.classList.remove('slabby-btn-destructive');
    els.cameraBtn.classList.add('slabby-btn-primary');
  }
  if (els.cameraBtnLabel) els.cameraBtnLabel.textContent = COPY.startCamera;
  if (els.freezeBtn) els.freezeBtn.classList.add('hidden');
  if (els.flipBtn) els.flipBtn.classList.add('hidden');
  if (els.freezeBtnLabel) els.freezeBtnLabel.textContent = COPY.freeze;

  if (clearStage && els.canvas && els.placeholder) {
    const ctx = els.canvas.getContext('2d');
    ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
    els.canvas.classList.add('hidden');
    els.placeholder.classList.remove('hidden');
    lastDetections = [];
    lastPhotoImage = null;
    selectedIndex = -1;
    if (els.resultsWrap) els.resultsWrap.classList.add('hidden');
    if (els.clearBtn) els.clearBtn.classList.add('hidden');
    setStatus(els, session ? COPY.ready(activeProvider) : COPY.idle);
  }
}

async function analyzeImageObject(els, img) {
  stopCamera(els);
  lastPhotoImage = img;
  selectedIndex = -1;

  els.placeholder.classList.add('hidden');
  els.video.classList.add('hidden');
  els.canvas.classList.remove('hidden');
  els.canvas.classList.remove('absolute', 'inset-0', 'pointer-events-none');
  if (els.clearBtn) els.clearBtn.classList.remove('hidden');

  // Show photo right away while model loads on first click
  drawDetections(els.canvas, img, img.naturalWidth, img.naturalHeight, [], { drawSource: true });

  await initSlabbyDetector(els);
  setStatus(els, COPY.analyzingPhoto, { loading: true });

  const t0 = performance.now();
  const detections = await detectHoldsOnElement(img, img.naturalWidth, img.naturalHeight, {
    liveTracking: false,
  });
  const elapsed = Math.round(performance.now() - t0);

  lastDetections = detections;
  drawDetections(els.canvas, img, img.naturalWidth, img.naturalHeight, detections, {
    drawSource: true,
  });
  setStatus(els, COPY.photoDone(detections.length, elapsed));
  renderResultsList(els, detections);
  fireToolCompleteOnce('photo', detections.length);
}

function handlePhotoFile(els, file) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = async () => {
    try {
      await analyzeImageObject(els, img);
    } catch (_err) {
      // Status already updated in initSlabbyDetector
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

async function startLiveCamera(els) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus(els, COPY.cameraUnsupported, { error: true });
    return;
  }

  stopCamera(els);
  lastPhotoImage = null;
  selectedIndex = -1;

  try {
    setStatus(els, COPY.cameraStarting, { loading: true });
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: currentFacingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (_err) {
    setStatus(els, COPY.cameraDenied, { error: true });
    return;
  }

  els.video.srcObject = mediaStream;
  els.video.classList.remove('hidden');
  els.placeholder.classList.add('hidden');
  els.canvas.classList.remove('hidden');
  els.canvas.classList.add('absolute', 'inset-0', 'pointer-events-none');
  if (els.clearBtn) els.clearBtn.classList.add('hidden');

  await els.video.play();

  try {
    await initSlabbyDetector(els);
  } catch (_err) {
    stopCamera(els, { clearStage: true });
    return;
  }

  if (tracker) tracker.reset();
  liveLoopRunning = true;
  liveFrozen = false;

  els.cameraBtn.classList.remove('slabby-btn-primary');
  els.cameraBtn.classList.add('slabby-btn-destructive');
  if (els.cameraBtnLabel) els.cameraBtnLabel.textContent = COPY.stopCamera;
  if (els.freezeBtn) els.freezeBtn.classList.remove('hidden');
  if (els.flipBtn) els.flipBtn.classList.remove('hidden');

  let lastUiListUpdate = 0;

  const tick = async () => {
    if (!liveLoopRunning) return;
    if (!liveFrozen && !liveInferenceBusy && els.video.readyState >= 2 && els.video.videoWidth > 0) {
      liveInferenceBusy = true;
      const t0 = performance.now();
      try {
        const dets = await detectHoldsOnElement(
          els.video,
          els.video.videoWidth,
          els.video.videoHeight,
          { liveTracking: true }
        );
        const ms = Math.round(performance.now() - t0);
        if (liveLoopRunning && !liveFrozen) {
          lastDetections = dets;
          drawDetections(els.canvas, els.video, els.video.videoWidth, els.video.videoHeight, dets, {
            drawSource: false,
          });
          setStatus(els, COPY.cameraRunning(dets.length, ms, activeProvider));
          const now = performance.now();
          if (now - lastUiListUpdate > 450) {
            lastUiListUpdate = now;
            renderResultsList(els, dets);
          }
          fireToolCompleteOnce('live_ar', dets.length);
        }
      } catch (_err) {
        // Keep loop resilient across transient frame hiccups
      } finally {
        liveInferenceBusy = false;
      }
    }
    if (liveLoopRunning) {
      requestAnimationFrame(tick);
    }
  };

  requestAnimationFrame(tick);
}

function bindEvents() {
  const els = getElements();
  if (!els.root) return;

  setStatus(els, COPY.idle);

  if (els.uploadBtn && els.fileInput) {
    els.uploadBtn.addEventListener('click', () => els.fileInput.click());
  }

  if (els.fileInput) {
    els.fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handlePhotoFile(els, file);
      els.fileInput.value = '';
    });
  }

  if (els.cameraBtn) {
    els.cameraBtn.addEventListener('click', () => {
      if (liveLoopRunning) {
        stopCamera(els, { clearStage: true });
      } else {
        startLiveCamera(els);
      }
    });
  }

  if (els.freezeBtn) {
    els.freezeBtn.addEventListener('click', () => {
      if (!liveLoopRunning) return;
      liveFrozen = !liveFrozen;
      if (liveFrozen) {
        els.video.pause();
        if (els.freezeBtnLabel) els.freezeBtnLabel.textContent = COPY.resume;
        setStatus(els, COPY.cameraFrozen);
        renderResultsList(els, lastDetections);
      } else {
        els.video.play();
        if (els.freezeBtnLabel) els.freezeBtnLabel.textContent = COPY.freeze;
      }
    });
  }

  if (els.flipBtn) {
    els.flipBtn.addEventListener('click', () => {
      currentFacingMode = currentFacingMode === 'environment' ? 'user' : 'environment';
      if (liveLoopRunning) startLiveCamera(els);
    });
  }

  if (els.clearBtn) {
    els.clearBtn.addEventListener('click', () => stopCamera(els, { clearStage: true }));
  }

  if (els.confRange) {
    els.confRange.addEventListener('input', () => {
      const val = Number(els.confRange.value);
      userConfidence = val / 100;
      if (els.confValue) els.confValue.textContent = `${val}%`;
    });
    els.confRange.addEventListener('change', async () => {
      if (lastPhotoImage && !liveLoopRunning && session) {
        await analyzeImageObject(els, lastPhotoImage);
      }
    });
  }

  // Click bounding box directly on static photo canvas to highlight hold tip
  if (els.canvas) {
    els.canvas.addEventListener('click', (e) => {
      if (liveLoopRunning || !lastDetections.length) return;
      const rect = els.canvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const hitIdx = lastDetections.findIndex(
        (d) => nx >= d.bbox.x && nx <= d.bbox.x + d.bbox.w && ny >= d.bbox.y && ny <= d.bbox.y + d.bbox.h
      );
      if (hitIdx !== -1) {
        selectedIndex = selectedIndex === hitIdx ? -1 : hitIdx;
        renderResultsList(els, lastDetections);
        redrawCurrentSelection(els);
      }
    });
  }

  // Drag & drop climbing wall photo onto stage
  if (els.stageWrap) {
    ['dragenter', 'dragover'].forEach((evt) => {
      els.stageWrap.addEventListener(evt, (e) => {
        e.preventDefault();
        els.stageWrap.classList.add('ring-2', 'ring-[#4583E2]');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      els.stageWrap.addEventListener(evt, (e) => {
        e.preventDefault();
        els.stageWrap.classList.remove('ring-2', 'ring-[#4583E2]');
      });
    });
    els.stageWrap.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handlePhotoFile(els, file);
    });
  }

  // Clipboard paste support (Ctrl+V wall screenshot!)
  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const file = it.getAsFile();
        if (file) {
          handlePhotoFile(els, file);
          break;
        }
      }
    }
  });

  window.addEventListener('pagehide', () => stopCamera(els));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEvents);
} else {
  bindEvents();
}
