"use client";

import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import type { FaceAnalysisAdapter } from "@/lib/ai/types";
import { AppError } from "@/lib/errors";

export async function createMediaPipeFaceLandmarker() {
  const modelAssetPath = process.env.NEXT_PUBLIC_FACE_LANDMARKER_MODEL_URL;
  if (
    !modelAssetPath ||
    !modelAssetPath.startsWith("/") ||
    modelAssetPath.startsWith("//")
  ) {
    throw new AppError(
      "Set NEXT_PUBLIC_FACE_LANDMARKER_MODEL_URL to a local model path, such as /models/face_landmarker.task.",
      503,
      "MODEL_NOT_CONFIGURED",
    );
  }

  const { FaceLandmarker, FilesetResolver } = await import(
    "@mediapipe/tasks-vision"
  );
  const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath },
    runningMode: "VIDEO",
    numFaces: 1,
  });
}

export class MediaPipeFaceAdapter
  implements FaceAnalysisAdapter<HTMLVideoElement>
{
  constructor(private readonly landmarker: FaceLandmarker) {}

  async analyze(video: HTMLVideoElement) {
    const result = this.landmarker.detectForVideo(video, performance.now());
    return {
      landmarks: result.faceLandmarks.map((landmarks) =>
        landmarks.map(({ x, y, z }) => ({ x, y, z })),
      ),
    };
  }

  dispose() {
    this.landmarker.close();
  }
}
