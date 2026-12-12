import type { ResolvedMcpServer } from "@t3tools/contracts";

/** A Dataverse MCP endpoint: `https://<org>.crm*.dynamics.com/api/mcp`. */
export function dynamicsHostOf(server: ResolvedMcpServer): string | undefined {
  if (server.transport.type !== "http") return undefined;
  const url = URL.canParse(server.transport.url) ? new URL(server.transport.url) : undefined;
  if (url === undefined || url.protocol !== "https:") return undefined;
  if (!/^[a-z0-9-]+\.crm[0-9]*\.dynamics\.com$/i.test(url.hostname)) return undefined;
  if (url.pathname.replace(/\/+$/, "") !== "/api/mcp") return undefined;
  return url.hostname.toLowerCase();
}
