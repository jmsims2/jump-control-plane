import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  threadRecordKeyOf,
  type EnvironmentId,
  type RecordEntity,
  type ThreadId,
  type ThreadRecordLink,
} from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, BuildingIcon, MessageSquareIcon, PlugIcon } from "lucide-react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useVisibleThreadShells } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";

import { RelativeTime } from "../RelativeTime";
import { PageEmptyState, PageEmptyTile, PageEmptyTiles } from "../PageEmptyState";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { RECORD_STAGE_TONE, useRecordPresentation } from "./useRecordPresentation";

interface RecordThread {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly updatedAt: string;
}

interface AccountEntry {
  readonly key: string;
  readonly link: ThreadRecordLink;
  readonly environmentId: EnvironmentId;
  readonly threads: ReadonlyArray<RecordThread>;
  readonly lastActivityAt: string;
}

const SECTIONS: ReadonlyArray<RecordEntity> = ["opportunity", "account"];
const VISIBLE_THREADS = 3;

function useAccountEntries(): ReadonlyArray<AccountEntry> {
  const shells = useVisibleThreadShells();
  const byKey = new Map<string, AccountEntry>();
  for (const shell of shells) {
    if (shell.archivedAt !== null || !shell.records?.length) continue;
    const thread: RecordThread = {
      environmentId: shell.environmentId,
      threadId: shell.id,
      title: shell.title,
      updatedAt: shell.updatedAt,
    };
    for (const link of shell.records) {
      const key = threadRecordKeyOf(link);
      const existing = byKey.get(key);
      byKey.set(key, {
        key,
        link: existing?.link ?? link,
        environmentId: existing?.environmentId ?? shell.environmentId,
        threads: [...(existing?.threads ?? []), thread],
        lastActivityAt:
          existing && existing.lastActivityAt > shell.updatedAt
            ? existing.lastActivityAt
            : shell.updatedAt,
      });
    }
  }
  return [...byKey.values()]
    .map((entry) => ({
      ...entry,
      threads: entry.threads.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }))
    .toSorted((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}

function AccountCard({ entry }: { entry: AccountEntry }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { title, url, Icon, entityLabel, stage, problem, meta } = useRecordPresentation(
    entry.link,
    entry.environmentId,
  );
  const shown = entry.threads.slice(0, VISIBLE_THREADS);
  const hidden = entry.threads.length - shown.length;

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4 shadow-xs/5">
      <header className="flex min-w-0 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon aria-hidden className="size-4.5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="line-clamp-2 text-sm leading-5 font-semibold text-foreground">{title}</h3>
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {stage ? (
              <span
                className={cn(
                  "shrink-0 rounded-full bg-muted px-2 py-0.5 font-medium",
                  RECORD_STAGE_TONE[stage.category],
                )}
              >
                {stage.name}
              </span>
            ) : (
              <span className="shrink-0">{entityLabel}</span>
            )}
            {meta.map((part) => (
              <span key={part} className="min-w-0 truncate">
                {part}
              </span>
            ))}
          </p>
          {problem !== null ? <p className="text-xs text-muted-foreground/80">{problem}</p> : null}
        </div>
        <Button
          size="sm"
          variant="outline"
          render={<a href={url} target="_blank" rel="noopener noreferrer" />}
          aria-label={gt`Open ${{ title }} in Dynamics 365`}
        >
          <T context="button: open a CRM record in its own app">Open in Dynamics</T>
          <ArrowUpRightIcon aria-hidden />
        </Button>
      </header>
      <ul className="flex flex-col border-t border-border/60 pt-2">
        {shown.map((thread) => (
          <li key={`${thread.environmentId}:${thread.threadId}`}>
            <button
              type="button"
              className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground/90 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={() =>
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(
                    scopeThreadRef(thread.environmentId, thread.threadId),
                  ),
                })
              }
            >
              <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{thread.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                <RelativeTime timestamp={thread.updatedAt} />
              </span>
            </button>
          </li>
        ))}
        {hidden > 0 ? (
          <li className="px-2 pt-1 text-xs text-muted-foreground">
            {gt`And ${{ count: hidden }} more conversations`}
          </li>
        ) : null}
      </ul>
    </article>
  );
}

function AccountsEmpty() {
  const gt = useGT();
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <PageEmptyState
        icon={<BuildingIcon />}
        title={gt`No accounts yet`}
        description={gt`When an agent works on a Dynamics 365 account or opportunity, it links the record to the conversation. Linked records gather here, with their latest stage, owner and value.`}
      >
        <PageEmptyTiles wide>
          <PageEmptyTile
            icon={<PlugIcon />}
            title={gt`Connect your CRM`}
            description={gt`Add the Dynamics 365 connector and sign in once.`}
          >
            <Button size="sm" variant="ghost" render={<Link to="/settings/tools" />}>
              <T>Open connectors</T>
            </Button>
          </PageEmptyTile>
          <PageEmptyTile
            icon={<MessageSquareIcon />}
            title={gt`Ask about an account`}
            description={gt`Try “Prepare a renewal plan for the Contoso opportunity.”`}
          >
            <Button size="sm" variant="ghost" render={<Link to="/new" />}>
              <T>Start a conversation</T>
            </Button>
          </PageEmptyTile>
        </PageEmptyTiles>
      </PageEmptyState>
    </div>
  );
}

export function AccountsPage() {
  const entries = useAccountEntries();
  const sectionTitle = {
    opportunity: <T context="section of CRM opportunities">Opportunities</T>,
    account: <T context="section of CRM accounts">Accounts</T>,
  } satisfies Record<RecordEntity, unknown>;

  return (
    <SidebarInset
      {...workspaceAreaProps("accounts", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <h1 className="flex-1 truncate text-sm font-medium">
            <T context="page title: CRM accounts and opportunities">Accounts</T>
          </h1>
        </WorkspacePageHeader>
        {entries.length === 0 ? (
          <AccountsEmpty />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <WorkspacePageContainer width="wide">
              {SECTIONS.map((entity) => {
                const section = entries.filter((entry) => entry.link.entity === entity);
                if (section.length === 0) return null;
                return (
                  <section key={entity} className="flex flex-col gap-3">
                    <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      {sectionTitle[entity]}
                      <span className="tabular-nums text-muted-foreground/70">
                        {section.length}
                      </span>
                    </h2>
                    <div className="grid gap-3 lg:grid-cols-2">
                      {section.map((entry) => (
                        <AccountCard key={entry.key} entry={entry} />
                      ))}
                    </div>
                  </section>
                );
              })}
            </WorkspacePageContainer>
          </div>
        )}
      </div>
    </SidebarInset>
  );
}
