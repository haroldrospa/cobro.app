// On-device AI Facial Recognition Service using @vladmandic/face-api
// High-accuracy production pipeline for real-world POS/restaurant attendance:
// - Local-first model loading (/models/face-api) with CDN fallback + WebGL shader warmup
// - Full 68-point facial landmarks (faceLandmark68Net) for precise alignment & tighter 128-D embeddings
// - Automatic low-light brightness/contrast enhancement for dim lounges/restaurants
// - Multi-sample + L2 centroid matching with margin guard and 2-frame temporal confirmation

type FaceApiModule = typeof import('@vladmandic/face-api');

const MODEL_SOURCES = [
  '/models/face-api',
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model',
  'https://unpkg.com/@vladmandic/face-api/model',
];

let faceApiPromise: Promise<FaceApiModule> | null = null;
let modelsLoaded = false;
let modelsWarmedUp = false;
let modelsLoadingPromise: Promise<void> | null = null;

// Reusable offscreen canvas for low-light normalization (zero GC churn per frame)
let prepCanvas: HTMLCanvasElement | null = null;
let lumaCanvas: HTMLCanvasElement | null = null;

async function getFaceApi(): Promise<FaceApiModule> {
  if (!faceApiPromise) {
    faceApiPromise = import('@vladmandic/face-api');
  }
  return faceApiPromise;
}

export function areFaceModelsReady(): boolean {
  return modelsLoaded;
}

/**
 * Loads TinyFaceDetector (189KB) + Full 68-point Landmarks (348KB) + FaceRecognitionNet (6.3MB)
 * from local /models/face-api first, then warms up WebGL shaders so real frames run instantaneously.
 */
export async function ensureFaceModelsLoaded(
  onProgress?: (status: string) => void
): Promise<void> {
  if (modelsLoaded && modelsWarmedUp) return;
  if (modelsLoadingPromise) return modelsLoadingPromise;

  modelsLoadingPromise = (async () => {
    onProgress?.('Iniciando motor biométrico...');
    const faceapi = await getFaceApi();

    if (!modelsLoaded) {
      let lastError: unknown = null;
      for (const baseUrl of MODEL_SOURCES) {
        try {
          onProgress?.('Cargando modelos de precisión facial...');
          await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(baseUrl),
            faceapi.nets.faceLandmark68Net.loadFromUri(baseUrl),
            faceapi.nets.faceRecognitionNet.loadFromUri(baseUrl),
          ]);
          modelsLoaded = true;
          break;
        } catch (err) {
          console.warn(`[FaceAPI] Error loading models from ${baseUrl}:`, err);
          lastError = err;
        }
      }

      if (!modelsLoaded) {
        modelsLoadingPromise = null;
        throw new Error(
          `No se pudieron cargar los modelos de reconocimiento facial. (${String(lastError)})`
        );
      }
    }

    if (!modelsWarmedUp && typeof document !== 'undefined') {
      try {
        onProgress?.('Optimizando aceleración gráfica...');
        const dummy = document.createElement('canvas');
        dummy.width = 128;
        dummy.height = 128;
        const ctx = dummy.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#808080';
          ctx.fillRect(0, 0, 128, 128);
        }
        await faceapi
          .detectSingleFace(dummy, new faceapi.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.9 }))
          .withFaceLandmarks(false);
        modelsWarmedUp = true;
      } catch {
        modelsWarmedUp = true;
      }
    }

    onProgress?.('Listo');
  })();

  return modelsLoadingPromise;
}

export function preloadFaceModels(): void {
  if (modelsLoaded && modelsWarmedUp) return;
  ensureFaceModelsLoaded().catch(() => {
    // Silent background preload
  });
}

/**
 * Estimates average brightness (0..255) of the center region of the video frame.
 */
function estimateCenterBrightness(video: HTMLVideoElement): number {
  try {
    if (!lumaCanvas) {
      lumaCanvas = document.createElement('canvas');
      lumaCanvas.width = 32;
      lumaCanvas.height = 32;
    }
    const ctx = lumaCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 128;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const sw = vw * 0.5;
    const sh = vh * 0.5;
    ctx.drawImage(video, vw * 0.25, vh * 0.25, sw, sh, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return sum / (32 * 32);
  } catch {
    return 128;
  }
}

/**
 * Returns an enhanced canvas when lighting is dim (restaurants, lounges, evening shifts),
 * otherwise returns the raw video element directly for maximum speed.
 */
function prepareFrameForRecognition(video: HTMLVideoElement): {
  source: HTMLVideoElement | HTMLCanvasElement;
  brightness: number;
  isLowLight: boolean;
} {
  const brightness = estimateCenterBrightness(video);
  const isLowLight = brightness < 65;

  if (brightness >= 88) {
    return { source: video, brightness, isLowLight: false };
  }

  try {
    const w = Math.min(video.videoWidth, 480);
    const h = Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * w);
    if (!prepCanvas) {
      prepCanvas = document.createElement('canvas');
    }
    if (prepCanvas.width !== w || prepCanvas.height !== h) {
      prepCanvas.width = w;
      prepCanvas.height = h;
    }
    const ctx = prepCanvas.getContext('2d');
    if (!ctx) return { source: video, brightness, isLowLight };

    const boost = brightness < 45 ? 1.48 : 1.24;
    ctx.filter = `brightness(${boost}) contrast(1.12)`;
    ctx.drawImage(video, 0, 0, w, h);
    ctx.filter = 'none';
    return { source: prepCanvas, brightness, isLowLight };
  } catch {
    return { source: video, brightness, isLowLight };
  }
}

export interface FastFacePoseResult {
  box: { x: number; y: number; width: number; height: number };
  score: number;
  yaw: number;
  pitch: number;
  sizeRatio: number;
  centerOffset: number;
  brightness: number;
  isLowLight: boolean;
  isAligned: boolean;
  guidance: string | null;
}

/**
 * Fast (~18-30ms) face, pose & lighting analyzer for live Apple Face ID UI.
 */
export async function detectFacePoseFast(
  video: HTMLVideoElement
): Promise<FastFacePoseResult | null> {
  if (!modelsLoaded || video.readyState < 2 || !video.videoWidth) return null;
  const faceapi = await getFaceApi();

  const { source, brightness, isLowLight } = prepareFrameForRecognition(video);
  const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.height;

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.45,
  });

  const result = await faceapi
    .detectSingleFace(source, options)
    .withFaceLandmarks(false);

  if (!result) return null;

  const { x, y, width, height } = result.detection.box;
  const cx = (x + width / 2) / sw;
  const cy = (y + height / 2) / sh;
  const centerOffset = Math.hypot(cx - 0.5, cy - 0.5) * 2;
  const sizeRatio = width / sw;

  let yaw = 0;
  let pitch = 0;
  try {
    const pts = result.landmarks.positions;
    if (pts.length >= 68) {
      const leftEye = pts[36];
      const rightEye = pts[45];
      const nose = pts[30];
      const chin = pts[8];
      const eyeMidX = (leftEye.x + rightEye.x) / 2;
      const eyeMidY = (leftEye.y + rightEye.y) / 2;
      const eyeSpan = Math.max(1, Math.abs(rightEye.x - leftEye.x));
      const faceVert = Math.max(1, Math.abs(chin.y - eyeMidY));

      yaw = Math.max(-1, Math.min(1, (nose.x - eyeMidX) / (eyeSpan * 0.45)));
      const actualNoseRatio = (nose.y - eyeMidY) / faceVert;
      pitch = Math.max(-1, Math.min(1, (actualNoseRatio - 0.42) * 3.5));
    }
  } catch {
    // neutral pose fallback
  }

  let guidance: string | null = null;
  if (sizeRatio < 0.17) {
    guidance = 'Acércate un poco a la cámara';
  } else if (sizeRatio > 0.80) {
    guidance = 'Aléjate un poco de la cámara';
  } else if (centerOffset > 0.50) {
    guidance = 'Centra tu rostro en el círculo';
  }

  return {
    box: { x, y, width, height },
    score: result.detection.score,
    yaw,
    pitch,
    sizeRatio,
    centerOffset,
    brightness,
    isLowLight,
    isAligned: guidance === null,
    guidance,
  };
}

export interface DetectedFaceResult {
  descriptor: number[];
  box: { x: number; y: number; width: number; height: number };
  score: number;
  isLowLight: boolean;
}

/**
 * Extracts a high-precision 128-D face descriptor using full 68-point landmarks
 * and automatic low-light normalization.
 */
export async function detectSingleFaceDescriptor(
  input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Promise<DetectedFaceResult | null> {
  await ensureFaceModelsLoaded();
  const faceapi = await getFaceApi();

  let source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement = input;
  let isLowLight = false;

  if (input instanceof HTMLVideoElement) {
    const prepped = prepareFrameForRecognition(input);
    source = prepped.source;
    isLowLight = prepped.isLowLight;
  }

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 256,
    scoreThreshold: 0.48,
  });

  const detection = await faceapi
    .detectSingleFace(source, options)
    .withFaceLandmarks(false)
    .withFaceDescriptor();

  if (!detection) return null;

  const { x, y, width, height } = detection.detection.box;
  return {
    descriptor: Array.from(detection.descriptor),
    box: { x, y, width, height },
    score: detection.detection.score,
    isLowLight,
  };
}

export function euclideanDistance(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/**
 * Computes the average (centroid) embedding of multiple face samples and prepends it
 * to the descriptor array for dramatically cleaner real-world recognition.
 */
export function buildEnrolledDescriptors(samples: number[][]): number[][] {
  const valid = samples.filter((s) => Array.isArray(s) && s.length === 128);
  if (valid.length <= 1) return valid;

  const centroid = new Array<number>(128).fill(0);
  for (const s of valid) {
    for (let i = 0; i < 128; i++) {
      centroid[i] += s[i];
    }
  }
  for (let i = 0; i < 128; i++) {
    centroid[i] = Number((centroid[i] / valid.length).toFixed(6));
  }

  // Filter out any outlier sample far from the centroid (> 0.55)
  const cleanSamples = valid.filter((s) => euclideanDistance(s, centroid) <= 0.55);
  const kept = cleanSamples.length > 0 ? cleanSamples : valid;

  return [centroid, ...kept.map((s) => s.map((v) => Number(v.toFixed(6))))];
}

export interface EnrolledFaceCandidate {
  id: string;
  full_name: string;
  descriptors: number[][] | null;
}

export interface FaceMatchResult {
  employeeId: string;
  employeeName: string;
  distance: number;
  confidence: number; // 0 to 1
  isInstantCertain: boolean; // true if distance <= 0.44 (no need to wait for 2nd frame)
}

/**
 * Matches a 128-D face probe against all enrolled employees using:
 * - Best-of-samples + centroid distance (blended score)
 * - Separation margin guard when multiple employees are enrolled
 * - Instant certainty tier (<= 0.44) vs 2-frame confirmation tier (<= 0.54)
 */
export function matchFaceDescriptor(
  probe: number[],
  candidates: EnrolledFaceCandidate[],
  threshold: number = 0.54
): FaceMatchResult | null {
  const scored: Array<{ id: string; name: string; distance: number }> = [];

  for (const candidate of candidates) {
    if (!candidate.descriptors || !Array.isArray(candidate.descriptors)) continue;

    const samples: number[][] = Array.isArray(candidate.descriptors[0])
      ? (candidate.descriptors as number[][])
      : [candidate.descriptors as unknown as number[]];

    const validSamples = samples.filter((s) => Array.isArray(s) && s.length === 128);
    if (validSamples.length === 0) continue;

    let minDist = Infinity;
    let sumTop2 = 0;
    const distances: number[] = [];

    for (const sample of validSamples) {
      const d = euclideanDistance(probe, sample);
      distances.push(d);
      if (d < minDist) minDist = d;
    }

    // Compute live centroid distance if candidate has multiple samples (backward compatible with older enrollments!)
    if (validSamples.length >= 2) {
      distances.sort((a, b) => a - b);
      sumTop2 = (distances[0] + distances[1]) / 2;
    } else {
      sumTop2 = minDist;
    }

    // Blend best single match (65%) with top-2 average (35%) for rock-solid stability
    const effectiveDist = minDist * 0.65 + sumTop2 * 0.35;
    scored.push({
      id: candidate.id,
      name: candidate.full_name,
      distance: effectiveDist,
    });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => a.distance - b.distance);

  const best = scored[0];
  const second = scored[1];

  if (best.distance > threshold) return null;

  // Margin guard: if 2+ employees are close in score and best isn't ultra-certain, avoid mix-up
  if (second && best.distance > 0.39 && second.distance - best.distance < 0.045) {
    return null;
  }

  // Intuitive percentage mapping: 0.30 -> 97%, 0.44 -> 88%, 0.54 -> 78%
  const confidence = Math.max(
    0.60,
    Math.min(0.99, Number((1.16 - best.distance * 0.68).toFixed(4)))
  );

  return {
    employeeId: best.id,
    employeeName: best.name,
    distance: best.distance,
    confidence,
    isInstantCertain: best.distance <= 0.44,
  };
}

/**
 * Captures a small square JPEG thumbnail (~5-8 KB) centered on the detected face.
 */
export function captureFaceThumbnail(
  video: HTMLVideoElement,
  box?: { x: number; y: number; width: number; height: number }
): string | null {
  try {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;

    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (box) {
      const pad = Math.max(box.width, box.height) * 0.35;
      const side = Math.min(Math.max(box.width, box.height) + pad * 2, Math.min(vw, vh));
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const sx = Math.max(0, Math.min(vw - side, cx - side / 2));
      const sy = Math.max(0, Math.min(vh - side, cy - side / 2));
      ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
    } else {
      const side = Math.min(vw, vh);
      const sx = (vw - side) / 2;
      const sy = (vh - side) / 2;
      ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
    }

    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}
