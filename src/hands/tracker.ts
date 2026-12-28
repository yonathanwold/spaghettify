import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { Point } from './gestures';

export type CameraProblem = 'blocked' | 'missing' | 'busy' | 'unsupported' | 'failed';

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(problem);
  }
}

/**
 * Webcam plus MediaPipe's hand model. The model files are served with the site
 * and run in the browser, so camera images never leave the computer.
 */
export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private lastFrame = -1;
  running = false;
  onEnded: () => void = () => {};

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: 'user' },
      });
    } catch (e) {
      const name = (e as DOMException).name;
      throw new CameraError(
        name === 'NotAllowedError' ? 'blocked' : name === 'NotFoundError' ? 'missing' : name === 'NotReadableError' ? 'busy' : 'failed',
      );
    }
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      this.landmarker ??= await this.load();
      this.video = video;
      this.running = true;
      stream.getVideoTracks()[0].addEventListener('ended', () => this.onEnded());
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      console.error(e);
      throw new CameraError('failed');
    }
  }

  stop() {
    (this.video?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video = null;
    this.running = false;
  }

  /** Hands in the newest camera frame, or null if there hasn't been a new one. */
  detect(now: number): { hands: Point[][]; aspect: number } | null {
    const { video, landmarker } = this;
    if (!video || !landmarker || video.readyState < 2 || video.currentTime === this.lastFrame) return null;
    this.lastFrame = video.currentTime;
    const result = landmarker.detectForVideo(video, now);
    return { hands: result.landmarks, aspect: video.videoWidth / video.videoHeight };
  }

  private async load() {
    // Loaded on demand: visitors who never turn on the camera skip the download.
    const { HandLandmarker } = await import('@mediapipe/tasks-vision');
    const file = (name: string) => new URL(`hands/${name}`, document.baseURI).href;
    const create = (delegate: 'GPU' | 'CPU') =>
      HandLandmarker.createFromOptions(
        { wasmLoaderPath: file('vision_wasm_internal.js'), wasmBinaryPath: file('vision_wasm_internal.wasm') },
        {
          baseOptions: { modelAssetPath: file('hand_landmarker.task'), delegate },
          runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
        },
      );
    return create('GPU').catch(() => create('CPU'));
  }
}
