import type { ToolActivitySource } from "@t3tools/contracts";

export type ToolSourceRef = Pick<ToolActivitySource, "key" | "name">;

/** Distinct connector sources in first-use order; browser and computer steps are not systems. */
export function integrationSources(
  sources: ReadonlyArray<ToolActivitySource | undefined>,
): ReadonlyArray<ToolSourceRef> {
  const seen = new Map<string, ToolSourceRef>();
  for (const source of sources) {
    if (source?.kind !== "integration" || seen.has(source.key)) continue;
    seen.set(source.key, { key: source.key, name: source.name });
  }
  return [...seen.values()];
}
