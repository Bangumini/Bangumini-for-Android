import { signal } from "nsh";
import type { AiringOffsets } from "../../shared/airing-offset";
import {
  getAiringOffsetsSnapshot,
  initializeAiringOffsets,
  setAiringOffsetAccount,
  setAiringOffsetDays,
  subscribeAiringOffsets,
} from "../api/airing-offset";

const offsetsSignal = signal<AiringOffsets>(getAiringOffsetsSnapshot());
let subscribed = false;

export const airingOffsets = () => offsetsSignal();

export async function bootstrapAiringOffsets(): Promise<void> {
  if (!subscribed) {
    subscribed = true;
    subscribeAiringOffsets(() => {
      offsetsSignal.set(getAiringOffsetsSnapshot());
    });
  }
  await initializeAiringOffsets();
  offsetsSignal.set(getAiringOffsetsSnapshot());
}

export async function switchAiringOffsetAccount(username: string | null): Promise<void> {
  await setAiringOffsetAccount(username);
  offsetsSignal.set(getAiringOffsetsSnapshot());
}

export async function updateAiringOffsetDays(subjectId: number, days: number): Promise<void> {
  await setAiringOffsetDays(subjectId, days);
  offsetsSignal.set(getAiringOffsetsSnapshot());
}
