import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export type Status = "triaging" | "review" | "sending" | "delivered" | "failed" | "rejected";

export interface Triage {
  category: "bug" | "feature" | "question" | "other";
  priority: "low" | "medium" | "high";
  reply: string;
  nextSteps: string;
}

export interface StoredRequest {
  id: string;
  title: string;
  requester: string;
  description: string;
  receivedAt: string;
  status: Status;
  attempts: number;
  triage?: Triage;
  triageError?: string;
  reply?: string;
  embedding?: number[];
}

export function load(dataFile: string): StoredRequest[] {
  return existsSync(dataFile) ? JSON.parse(readFileSync(dataFile, "utf8")) : [];
}

// Write then rename, so the MCP server never reads a half-written file.
export function save(dataFile: string, items: StoredRequest[]): void {
  writeFileSync(dataFile + ".tmp", JSON.stringify(items, null, 2));
  renameSync(dataFile + ".tmp", dataFile);
}
