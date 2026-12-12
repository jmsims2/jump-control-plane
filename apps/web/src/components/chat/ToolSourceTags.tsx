import { MCP_CONNECTOR_PRESETS } from "../settings/mcpConnectorPresets";
import type { ToolSourceRef } from "./toolSources";

/** A connector's server name as the product the club knows ("dynamics" is "Dynamics 365"). */
export function connectorProductName(serverName: string): string {
  const name = serverName.trim().toLowerCase().replace(/\s+/gu, "-");
  const preset = MCP_CONNECTOR_PRESETS.find((entry) => entry.name === name);
  if (preset) return preset.product;
  return serverName.charAt(0).toUpperCase() + serverName.slice(1);
}

/** The business system behind a connector step. */
function toolSourceLabel(source: ToolSourceRef): string {
  const server = source.key.replace(/^mcp:/u, "");
  return MCP_CONNECTOR_PRESETS.some((entry) => entry.name === server)
    ? connectorProductName(server)
    : connectorProductName(source.name);
}

export function ToolSourceTags({ sources }: { sources: ReadonlyArray<ToolSourceRef> | undefined }) {
  if (!sources || sources.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {sources.map((source) => (
        <SourceTag key={source.key}>{toolSourceLabel(source)}</SourceTag>
      ))}
    </span>
  );
}

/** The name of the system something came from, as a small tag. */
export function SourceTag({ children }: { children: string }) {
  return (
    <span className="shrink-0 rounded-sm border border-border/70 px-1 text-2xs leading-4 text-muted-foreground">
      {children}
    </span>
  );
}
