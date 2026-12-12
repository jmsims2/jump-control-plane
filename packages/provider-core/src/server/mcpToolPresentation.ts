import type { ToolActivityIcon, ToolActivitySource } from "@t3tools/contracts";
import { resolveT3McpToolDefinition } from "@t3tools/shared/t3McpToolPresentation";

export function normalizeMcpText(value: unknown, maxLength = 160): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().replace(/\s+/gu, " ");
  return text.length > 0 && text.length <= maxLength ? text : undefined;
}

export function normalizeMcpHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.href.length <= 4096
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function mcpToolPresentation(input: {
  readonly toolName?: unknown;
  readonly serverName?: unknown;
  readonly title?: unknown;
  readonly serverDisplayName?: unknown;
  readonly iconUrl?: unknown;
  readonly iconUrlDark?: unknown;
  readonly source?: unknown;
}): {
  readonly title?: string;
  readonly toolIcon?: ToolActivityIcon;
  readonly toolSource?: ToolActivitySource;
} {
  const source =
    typeof input.source === "object" && input.source !== null ? input.source : undefined;
  const qualified =
    typeof input.toolName === "string" ? /^mcp__(.+?)__(.+)$/i.exec(input.toolName) : null;
  const server = normalizeMcpText(input.serverName ?? qualified?.[1] ?? input.serverDisplayName);
  const tool = normalizeMcpText(qualified?.[2] ?? input.toolName);
  if (server && tool && resolveT3McpToolDefinition(`${server}.${tool}`)) return {};
  const title =
    normalizeMcpText(input.title) ??
    (server && tool ? normalizeMcpText(tool.replace(/[_-]+/gu, " ")) : undefined);
  if (!server) return title ? { title } : {};
  const name =
    normalizeMcpText(input.serverDisplayName) ??
    normalizeMcpText(source && Reflect.get(source, "name")) ??
    normalizeMcpText(server.replace(/[_-]+/gu, " ")) ??
    server;
  const logoUrl =
    normalizeMcpHttpUrl(input.iconUrl) ??
    normalizeMcpHttpUrl(source && Reflect.get(source, "logoUrl"));
  const logoUrlDark =
    normalizeMcpHttpUrl(input.iconUrlDark) ??
    normalizeMcpHttpUrl(source && Reflect.get(source, "logoUrlDark"));
  const icon = logoUrl
    ? { _tag: "themed-logo" as const, logoUrl, ...(logoUrlDark ? { logoUrlDark } : {}) }
    : undefined;
  return {
    ...(title ? { title } : {}),
    ...(icon ? { toolIcon: icon } : {}),
    toolSource: {
      key: `mcp:${server.toLowerCase()}`,
      name,
      kind: "integration",
      ...(icon ? { icon } : {}),
    },
  };
}

/**
 * A connector tool's approval: the system it acts in, and the action with its fields, so a person
 * approves "Update record" in Dynamics rather than a raw tool call. T3's own tools return nothing.
 */
export function mcpConnectorApproval(input: {
  readonly serverName?: string;
  readonly toolName: string;
  readonly input: unknown;
}): { readonly appName: string; readonly prompt: string } | undefined {
  const presentation = mcpToolPresentation({
    serverName: input.serverName,
    toolName: input.toolName,
  });
  if (presentation.toolSource === undefined || presentation.title === undefined) return undefined;
  const action = presentation.title.charAt(0).toUpperCase() + presentation.title.slice(1);
  const fields = isRecord(input.input)
    ? presentEntries(input.input)
        .slice(0, 8)
        .flatMap(([key, value]) => approvalFieldLines(key, value))
    : [];
  return { appName: presentation.toolSource.name, prompt: [action, ...fields].join("\n") };
}

const APPROVAL_LIST_ITEMS = 10;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const presentEntries = (value: Record<string, unknown>) =>
  Object.entries(value).filter(
    ([, entry]) => entry !== undefined && entry !== null && entry !== "",
  );

/** A list of records reads one per line, so a person can check each one they approve. */
function approvalFieldLines(key: string, value: unknown): ReadonlyArray<string> {
  if (!Array.isArray(value) || !value.some(isRecord)) {
    return [`${key}: ${approvalFieldText(value)}`];
  }
  const shown = value.slice(0, APPROVAL_LIST_ITEMS).map((item) => `- ${approvalFieldText(item)}`);
  const more = value.length - shown.length;
  return [`${key}:`, ...shown, ...(more > 0 ? [`- and ${more} more`] : [])];
}

function approvalFieldText(value: unknown): string {
  return clip(inlineText(value));
}

/**
 * Records read as `field: value` pairs rather than JSON. A record nested in one, such as a lookup
 * `{ relatedTable, recordId }`, reads as its values.
 */
function inlineText(value: unknown, nested = false): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((entry) => inlineText(entry, nested)).join(", ");
  if (isRecord(value)) {
    const entries = presentEntries(value);
    return nested
      ? entries.map(([, entry]) => inlineText(entry, true)).join(" ")
      : entries.map(([key, entry]) => `${key}: ${inlineText(entry, true)}`).join(" · ");
  }
  return JSON.stringify(value) ?? String(value);
}

function clip(value: string): string {
  const text = value.replace(/\s+/gu, " ").trim();
  return text.length <= 160 ? text : `${Array.from(text).slice(0, 157).join("")}...`;
}
