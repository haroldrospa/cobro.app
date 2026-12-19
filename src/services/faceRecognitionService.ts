// On-device AI Facial Recognition Service using @vladmandic/face-api
// Optimized for Apple Face ID-like speed:
// - Background model preloading + WebGL shader warmup
// - Ultra-fast Stage 1 (~15ms): TinyFaceDetector (224px) + Tiny Landmarks for 30+ FPS ring & head pose
// - Stage 2 (~160ms): 128-D FaceRecognitionNet descriptor extraction ONLY on crisp keyframes

type FaceApiModule = typeof import('@vladmandic/face-api');

const MODEL_CDNS = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model',
  'https://unpkg.com/@vladmandic/face-api/model',
];

let faceApiPromise: Promise<FaceApiModule> | null = null;
let modelsLoaded = false;
let modelsWarmedUp = false;
let modelsLoadingPromise: Promise<void> | null = null;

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
 * Loads the 3 lightweight models and warms up WebGL shaders on a tiny canvas
 * so the first real camera frame detects instantaneously (<25ms).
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
      for (const baseUrl of MODEL_CDNS) {
        try {
          onProgress?.('Preparando modelos de IA facial...');
          await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(baseUrl),
            faceapi.nets.faceLandmark68TinyNet.loadFromUri(baseUrl),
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
          `No se pudieron cargar los modelos de reconocimiento facial. Verifica tu conexión a internet. (${String(lastError)})`
        );
      }
    }

    // One-time WebGL shader warmup on a tiny offscreen canvas so live scanning has ZERO freeze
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
          .withFaceLandmarks(true);
        modelsWarmedUp = true;
      } catch {
        modelsWarmedUp = true;
      }
    }

    onProgress?.('Listo');
  })();

  return modelsLoadingPromise;
}

/**
 * Fire-and-forget silent preloader called when entering Attendance or Kiosk pages.
 */
export function preloadFaceModels(): void {
  if (modelsLoaded && modelsWarmedUp) return;
  ensureFaceModelsLoaded().catch(() => {
    // Silent failure on background preload; interactive UI will retry with feedback
  });
}

export interface FastFacePoseResult {
  box: { x: number; y: number; width: number; height: number };
  score: number;
  /** Approximate horizontal turn: -1 (left) .. 0 (center) .. +1 (right) */
  yaw: number;
  /** Approximate vertical tilt: -1 (up) .. 0 (center) .. +1 (down) */
  pitch: number;
  /** Relative face width vs video width (0..1) */
  sizeRatio: number;
  /** Distance of face center from frame center (0 = dead center, 1 = edge) */
  centerOffset: number;
  /** True when face is well-positioned inside the circular aperture */
  isAligned: boolean;
  /** Human guidance hint if not yet aligned */
  guidance: string | null;
}

/**
 * ULTRA-FAST (~15-25ms) face & head-pose tracker for smooth Apple Face ID UI.
 * Does NOT run the heavy 128-D recognition network.
 */
export async function detectFacePoseFast(
  video: HTMLVideoElement
): Promise<FastFacePoseResult | null> {
  if (!modelsLoaded || video.readyState < 2 || !video.videoWidth) return null;
  const faceapi = await getFaceApi();

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.48,
  });

  const result = await faceapi
    .detectSingleFace(video, options)
    .withFaceLandmarks(true);

  if (!result) return null;

  const { x, y, width, height } = result.detection.box;
  const vw = video.videoWidth;
  const vh = video.videoHeight;

  const cx = (x + width / 2) / vw;
  const cy = (y + height / 2) / vh;
  const centerOffset = Math.hypot(cx - 0.5, cy - 0.5) * 2; // 0..~1.4
  const sizeRatio = width / vw;

  // Estimate head yaw & pitch from 68 landmarks (eyes, nose tip, jaw)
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

      // Normalized yaw (-1..+1) and pitch (-1..+1)
      yaw = Math.max(-1, Math.min(1, ((nose.x - eyeMidX) / (eyeSpan * 0.45))));
      const expectedNoseRatio = 0.42;
      const actualNoseRatio = (nose.y - eyeMidY) / faceVert;
      pitch = Math.max(-1, Math.min(1, (actualNoseRatio - expectedNoseRatio) * 3.5));
    }
  } catch {
    // Fallback to neutral pose
  }

  let guidance: string | null = null;
  if (sizeRatio < 0.19) {
    guidance = 'Acércate un poco a la cámara';
  } else if (sizeRatio > 0.78) {
    guidance = 'Aléjate un poco de la cámara';
  } else if (centerOffset > 0.46) {
    guidance = 'Centra tu rostro en el círculo';
  }

  return {
    box: { x, y, width, height },
    score: result.detection.score,
    yaw,
    pitch,
    sizeRatio,
    centerOffset,
    isAligned: guidance === null,
    guidance,
  };
}

export interface DetectedFaceResult {
  descriptor: number[];
  box: { x: number; y: number; width: number; height: number };
  score: number;
}

/**
 * Extracts a 128-D facial biometric descriptor from a crisp video frame.
 * Uses inputSize 224 for ~2x faster inference on mobile/iPad with high accuracy.
 */
export async function detectSingleFaceDescriptor(
  input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Promise<DetectedFaceResult | null> {
  await ensureFaceModelsLoaded();
  const faceapi = await getFaceApi();

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.5,
  });

  const detection = await faceapi
    .detectSingleFace(input, options)
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  if (!detection) return null;

  const { x, y, width, height } = detection.detection.box;
  return {
    descriptor: Array.from(detection.descriptor),
    box: { x, y, width, height },
    score: detection.detection.score,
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
}

export function matchFaceDescriptor(
  probe: number[],
  candidates: EnrolledFaceCandidate[],
  threshold: number = 0.50
): FaceMatchResult | null {
  let bestMatch: FaceMatchResult | null = null;

  for (const candidate of candidates) {
    if (!candidate.descriptors || !Array.isArray(candidate.descriptors)) continue;

    const samples: number[][] = Array.isArray(candidate.descriptors[0])
      ? (candidate.descriptors as number[][])
      : [candidate.descriptors as unknown as number[]];

    let minDistForCandidate = Infinity;
    for (const sample of samples) {
      if (!Array.isArray(sample) || sample.length !== 128) continue;
      const d = euclideanDistance(probe, sample);
      if (d < minDistForCandidate) minDistForCandidate = d;
    }

    if (minDistForCandidate <= threshold) {
      if (!bestMatch || minDistForCandidate < bestMatch.distance) {
        bestMatch = {
          employeeId: candidate.id,
          employeeName: candidate.full_name,
          distance: minDistForCandidate,
          confidence: Math.max(0.4, Math.min(0.99, Number((1 - minDistForCandidate * 0.75).toFixed(4)))),
        };
      }
    }
  }

  return bestMatch;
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
