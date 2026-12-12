import type { EnvironmentId } from "@t3tools/contracts";
import { Navigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { CornerDownLeftIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { customerOf, customerParamOf, type WorkItem } from "./accountsWorkspace.logic";
import { CustomerBar } from "./CustomerBar";
import { usePlayRunner } from "./usePlayRunner";
import { useWorkList } from "./useWorkList";

/** A customer with no conversation open: pick a play or ask, and the conversation opens. */
export function CustomerStartPage({ customerKey }: { customerKey: string | undefined }) {
  const { list, environmentId, loading, now } = useWorkList();
  const item =
    [...list.sections.flatMap((section) => section.items), ...list.snoozed, ...list.done].find(
      (entry) => customerParamOf(entry) === customerKey,
    ) ?? null;
  if (item === null || environmentId === null) {
    return loading ? null : <Navigate to="/" replace />;
  }
  return (
    <SidebarInset
      {...workspaceAreaProps("accounts", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <h1 className="flex-1 truncate text-sm font-medium">
            <T context="page title: a conversation about a customer that hasn't started">
              New conversation
            </T>
          </h1>
        </WorkspacePageHeader>
        <CustomerBar
          key={`bar:${item.key}`}
          item={item}
          environmentId={environmentId}
          now={now}
          conversation={null}
        />
        <AskAbout key={`ask:${item.key}`} item={item} environmentId={environmentId} />
      </div>
    </SidebarInset>
  );
}

function AskAbout({ item, environmentId }: { item: WorkItem; environmentId: EnvironmentId }) {
  const gt = useGT();
  const { run, busy } = usePlayRunner(item, environmentId, null);
  const [question, setQuestion] = useState("");
  const customer = customerOf(item);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="max-w-sm text-sm text-muted-foreground">
        <T context="empty conversation about a customer: how to begin">
          Pick a play above, or ask anything about <Var>{customer}</Var>.
        </T>
      </p>
      <form
        className="flex w-full max-w-xl items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (question.trim() === "") return;
          void run({ type: "question", question: question.trim() });
        }}
      >
        <Input
          value={question}
          onValueChange={setQuestion}
          placeholder={gt`Ask about ${{ customer }}…`}
          aria-label={gt`Ask about ${{ customer }}`}
          autoFocus
        />
        <Button
          type="submit"
          size="icon-sm"
          variant="outline"
          aria-label={gt`Ask`}
          disabled={busy || question.trim() === ""}
        >
          <CornerDownLeftIcon aria-hidden />
        </Button>
      </form>
    </div>
  );
}
