export type FaceLandmark = {
  x: number;
  y: number;
  z: number;
};

export type FaceAnalysis = {
  landmarks: FaceLandmark[][];
  confidence?: number;
};

export interface FaceAnalysisAdapter<Input> {
  analyze(input: Input): Promise<FaceAnalysis>;
  dispose(): void;
}
