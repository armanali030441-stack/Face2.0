import "server-only";
import { Job, Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { serviceUnavailable } from "@/lib/errors";

export const faceAnalysisQueueName = "faceweb-face-analysis";

export type FaceAnalysisJob = {
  userId: string;
  assetId: string;
  modelId: string;
};

let queue: Queue<FaceAnalysisJob> | undefined;

function createConnection() {
  if (!process.env.REDIS_URL) {
    throw serviceUnavailable(
      "The job queue requires Redis but REDIS_URL is not configured.",
    );
  }
  return new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

function getQueue() {
  queue ??= new Queue<FaceAnalysisJob>(faceAnalysisQueueName, {
    connection: createConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 10_000 },
    },
  });
  return queue;
}

export async function enqueueFaceAnalysis(input: FaceAnalysisJob) {
  return getQueue().add("analyze", input);
}

export function createFaceAnalysisWorker(
  processor: (job: Job<FaceAnalysisJob>) => Promise<unknown>,
) {
  return new Worker<FaceAnalysisJob>(
    faceAnalysisQueueName,
    (job) => processor(job),
    { connection: createConnection() },
  );
}

export async function closeFaceAnalysisQueue() {
  const currentQueue = queue;
  queue = undefined;
  await currentQueue?.close();
}
