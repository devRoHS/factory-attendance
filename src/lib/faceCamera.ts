import * as faceapi from '@vladmandic/face-api'
import { averageEmbeddings } from './faceMatch'

const MODEL_URL = '/models'

let modelsReady: Promise<void> | null = null

export async function loadFaceModels(): Promise<void> {
  if (!modelsReady) {
    modelsReady = (async () => {
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL)
      await faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL)
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    })().catch((err) => {
      modelsReady = null
      throw err
    })
  }
  await modelsReady
}

export type CameraFacing = 'user' | 'environment'

export async function openFaceCamera(
  facing: CameraFacing,
): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('이 브라우저는 카메라를 지원하지 않습니다.')
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: facing },
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
  })
}

export function stopFaceCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop())
}

export async function descriptorFromVideo(
  video: HTMLVideoElement,
): Promise<number[] | null> {
  if (video.readyState < 2 || video.videoWidth === 0) return null
  const result = await faceapi
    .detectSingleFace(
      video,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }),
    )
    .withFaceLandmarks(true)
    .withFaceDescriptor()
  if (!result) return null
  return Array.from(result.descriptor)
}

/** Capture several frames and average them into one embedding. */
export async function captureAveragedDescriptor(
  video: HTMLVideoElement,
  samples = 3,
): Promise<number[]> {
  const collected: number[][] = []
  for (let i = 0; i < samples + 4 && collected.length < samples; i += 1) {
    const descriptor = await descriptorFromVideo(video)
    if (descriptor) collected.push(descriptor)
    await new Promise((resolve) => window.setTimeout(resolve, 180))
  }
  const averaged = averageEmbeddings(collected)
  if (!averaged) {
    throw new Error('얼굴이 보이지 않습니다. 카메라를 정면으로 보고 다시 시도하세요.')
  }
  return averaged
}
