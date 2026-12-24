import os from "node:os";
import path from "node:path";

export function fleetHome(): string {
  const override = process.env.KEYFLEET_HOME?.trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), ".keyfleet");
}

export function configPath(): string {
  return path.join(fleetHome(), "config.json");
}

export function jobsDir(): string {
  return path.join(fleetHome(), "jobs");
}

export function usagePath(): string {
  return path.join(fleetHome(), "usage.jsonl");
}
