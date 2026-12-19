// On-device AI Facial Recognition Service using @vladmandic/face-api
// Lazy-loaded so it adds 0 KB to the initial POS/Dashboard bundle.

type FaceApiModule = typeof import('@vladmandic/face-api');

const MODEL_CDNS = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model',
  'https://unpkg.com/@vladmandic/face-api/model',
];

let faceApiPromise: Promise<FaceApiModule> | null = null;
let modelsLoaded = false;
let modelsLoadingPromise: Promise<void> | null = null;

async function getFaceApi(): Promise<FaceApiModule> {
  if (!faceApiPromise) {
    faceApiPromise = import('@vladmandic/face-api');
  }
  return faceApiPromise;
}

export async function ensureFaceModelsLoaded(
  onProgress?: (status: string) => void
): Promise<void> {
  if (modelsLoaded) return;
  if (modelsLoadingPromise) return modelsLoadingPromise;

  modelsLoadingPromise = (async () => {
    onProgress?.('Cargando motor de reconocimiento facial...');
    const faceapi = await getFaceApi();

    let lastError: unknown = null;
    for (const baseUrl of MODEL_CDNS) {
      try {
        onProgress?.('Descargando modelos de IA facial (solo la primera vez)...');
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(baseUrl),
          faceapi.nets.faceLandmark68TinyNet.loadFromUri(baseUrl),
          faceapi.nets.faceRecognitionNet.loadFromUri(baseUrl),
        ]);
        modelsLoaded = true;
        onProgress?.('Modelos listos');
        return;
      } catch (err) {
        console.warn(`[FaceAPI] Error loading models from ${baseUrl}:`, err);
        lastError = err;
      }
    }

    modelsLoadingPromise = null;
    throw new Error(
      `No se pudieron cargar los modelos de reconocimiento facial. Verifica tu conexión a internet. (${String(lastError)})`
    );
  })();

  return modelsLoadingPromise;
}

export interface DetectedFaceResult {
  descriptor: number[];
  box: { x: number; y: number; width: number; height: number };
  score: number;
}

export async function detectSingleFaceDescriptor(
  input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Promise<DetectedFaceResult | null> {
  await ensureFaceModelsLoaded();
  const faceapi = await getFaceApi();

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.55,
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

/**
 * Matches a 128-D face probe against all enrolled employee descriptors.
 * Threshold 0.50 is the sweet spot for TinyFaceDetector + FaceRecognitionNet
 * (strict enough to prevent false positives, tolerant to lighting variations).
 */
export function matchFaceDescriptor(
  probe: number[],
  candidates: EnrolledFaceCandidate[],
  threshold: number = 0.50
): FaceMatchResult | null {
  let bestMatch: FaceMatchResult | null = null;

  for (const candidate of candidates) {
    if (!candidate.descriptors || !Array.isArray(candidate.descriptors)) continue;

    // Support both single descriptor (number[]) and multi-sample (number[][])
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
          // Map distance [0..0.6] -> confidence [1.0..0.4]
          confidence: Math.max(0.4, Math.min(0.99, Number((1 - minDistForCandidate * 0.75).toFixed(4)))),
        };
      }
    }
  }

  return bestMatch;
}

/**
 * Captures a small square JPEG thumbnail (~5-8 KB) centered on the detected face
 * for visual identification in the attendance dashboard.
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
