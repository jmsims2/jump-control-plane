import {
  AuthOrchestrationOperateScope,
  threadRecordKeyOf,
  type ScopedThreadRef,
  type ThreadRecordLink,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Link2OffIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { setThreadDetailsExpanded, useThreadDetailsExpanded } from "~/threadDetailsExpandedStore";

import {
  RECORD_STAGE_TONE,
  recordKeyOf,
  useRecordPresentation,
} from "../records/useRecordPresentation";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ThreadDetailsControl, ThreadDetailsMoreButton } from "./ThreadDetailsControl";

function LinkedRecordRow({
  link,
  threadRef,
}: {
  link: ThreadRecordLink;
  threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const { title, url, Icon, entityLabel, stage, problem, meta } = useRecordPresentation(
    link,
    threadRef.environmentId,
  );
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const unlink = useAtomCommand(threadEnvironment.unlinkRecord, { reportFailure: true });
  const [pending, setPending] = useState(false);

  return (
    <div className="group/record relative pb-1.5">
      <ThreadDetailsControl
        part="title"
        render={
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={gt`${{ entity: entityLabel }}: ${{ title }}. Open in Dynamics 365.`}
          />
        }
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 line-clamp-2 whitespace-normal pe-6 leading-4.5">
          {title}
        </span>
      </ThreadDetailsControl>
      <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-1.5 ps-9 pe-2.5 text-xs text-muted-foreground">
        {stage ? (
          <span className={cn("shrink-0 font-medium", RECORD_STAGE_TONE[stage.category])}>
            {stage.name}
          </span>
        ) : null}
        {problem !== null ? (
          <span className="min-w-0 truncate">{problem}</span>
        ) : (
          meta.map((part) => (
            <span key={part} className="min-w-0 truncate">
              {part}
            </span>
          ))
        )}
      </div>
      {canOperate ? (
        <span className="absolute end-1.5 top-1.5 opacity-0 focus-within:opacity-100 group-hover/record:opacity-100 pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Unlink ${{ title }} from this thread`}
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  await unlink({
                    environmentId: threadRef.environmentId,
                    input: { threadId: threadRef.threadId, ...recordKeyOf(link) },
                  });
                  setPending(false);
                }}
              />
            }
            label={gt`Unlink from this thread`}
          >
            <Link2OffIcon aria-hidden className="size-3.5" />
          </SharedTooltipTrigger>
        </span>
      ) : null}
    </div>
  );
}

const VISIBLE_RECORDS = 3;

/** Business records linked to the thread, each with its live stage, owner and close date. */
export function ThreadDetailsRecordRows({
  links,
  threadRef,
}: {
  links: ReadonlyArray<ThreadRecordLink>;
  threadRef: ScopedThreadRef;
}) {
  const expanded = useThreadDetailsExpanded(threadRef, "records");
  const row = (link: ThreadRecordLink) => (
    <LinkedRecordRow key={threadRecordKeyOf(link)} link={link} threadRef={threadRef} />
  );
  if (links.length <= VISIBLE_RECORDS) return <>{links.map(row)}</>;
  const rest = links.slice(VISIBLE_RECORDS);
  return (
    <>
      {links.slice(0, VISIBLE_RECORDS).map(row)}
      {expanded ? <div className="flex flex-col">{rest.map(row)}</div> : null}
      <ThreadDetailsMoreButton
        expanded={expanded}
        remaining={rest.length}
        onToggle={() => setThreadDetailsExpanded(threadRef, "records", !expanded)}
      />
    </>
  );
}
