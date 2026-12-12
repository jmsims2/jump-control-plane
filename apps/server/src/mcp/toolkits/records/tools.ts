import {
  McpCapabilityUnavailableError,
  OrchestratorMcpFailure,
  RecordEntity,
  RecordFact,
  RecordReadError,
  ThreadId,
  ThreadRecordLinkSource,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import * as McpSchema from "effect/ai/McpSchema";
import * as Schema from "effect/Schema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as Orchestrator from "../../../orchestration-v2/Orchestrator.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ThreadRecordService from "../../../orchestration-v2/ThreadRecordService.ts";
import * as RecordService from "../../../record/RecordService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  Orchestrator.OrchestratorV2,
  RecordService.RecordService,
  ThreadRecordService.ThreadRecordService,
];

export const RecordTargetInput = Schema.Struct({
  entity: RecordEntity.annotate({ description: "The Dynamics 365 table the record is in." }),
  id: TrimmedNonEmptyString.annotate({
    description: "The record's GUID, such as a contactid or opportunityid.",
  }),
  host: Schema.optional(
    TrimmedNonEmptyString.annotate({
      description:
        "The org's host, such as contoso.crm.dynamics.com. Omit when only one Dynamics 365 connector is set up.",
    }),
  ),
  threadId: Schema.optional(
    ThreadId.annotate({ description: "Thread to act on. Omit for this thread." }),
  ),
});
export type RecordTargetInput = typeof RecordTargetInput.Type;

export class RecordThreadRequiredError extends Schema.TaggedError<RecordThreadRequiredError>()(
  "RecordThreadRequiredError",
  {},
) {
  override get message(): string {
    return "Pass threadId: this MCP client is not running inside a T3 thread.";
  }
}

export class RecordThreadNotFoundError extends Schema.TaggedError<RecordThreadNotFoundError>()(
  "RecordThreadNotFoundError",
  { threadId: Schema.String },
) {
  override get message(): string {
    return `Thread ${this.threadId} was not found.`;
  }
}

export class RecordInvalidIdError extends Schema.TaggedError<RecordInvalidIdError>()(
  "RecordInvalidIdError",
  { id: Schema.String },
) {
  override get message(): string {
    return `${this.id} is not a record GUID. Pass the record's id, such as a contactid.`;
  }
}

export class RecordLinkFailedError extends Schema.TaggedError<RecordLinkFailedError>()(
  "RecordLinkFailedError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Could not change the record link.";
  }
}

export const RecordToolError = Schema.Union([
  OrchestratorMcpFailure,
  McpCapabilityUnavailableError,
  RecordReadError,
  RecordThreadRequiredError,
  RecordThreadNotFoundError,
  RecordInvalidIdError,
  RecordLinkFailedError,
]);
export type RecordToolError = typeof RecordToolError.Type;

const RecordIdentity = {
  entity: RecordEntity,
  id: Schema.String,
  host: Schema.String,
};

export const LinkRecordResult = Schema.Struct({
  ...RecordIdentity,
  title: Schema.String,
  url: Schema.String,
  alreadyLinked: Schema.Boolean,
});
export type LinkRecordResult = typeof LinkRecordResult.Type;

export const UnlinkRecordResult = Schema.Struct({
  ...RecordIdentity,
  wasLinked: Schema.Boolean,
});
export type UnlinkRecordResult = typeof UnlinkRecordResult.Type;

export const ListThreadRecordsResult = Schema.Struct({
  records: Schema.Array(
    Schema.Struct({
      ...RecordIdentity,
      /** As the record was named when it was linked. */
      title: Schema.String,
      linkedBy: ThreadRecordLinkSource,
    }),
  ),
});
export type ListThreadRecordsResult = typeof ListThreadRecordsResult.Type;

const LinkRecordTool = Tool.make("link_record", {
  description:
    "Link a Dynamics 365 contact, account or opportunity to a thread so T3 Code shows its stage, owner and close date beside the thread and on the user's Accounts page. Link the records a thread is about. When the work leaves a next step for the user, call it again with nextStep to show it on the customer. When you looked the customer up in another system, such as Jump or the warehouse, also pass facts: what the user should see at a glance, such as seats, attendance and spend, each with its source.",
  parameters: Schema.Struct({
    ...RecordTargetInput.fields,
    nextStep: Schema.optional(
      TrimmedNonEmptyString.check(Schema.isMaxLength(160)).annotate({
        description:
          'One short line saying what happens next with this record, such as "Call Dana Tue about moving to Sec 112". Replaces the previous next step.',
      }),
    ),
    facts: Schema.optional(
      Schema.Array(
        Schema.Struct({
          label: RecordFact.fields.label.annotate({
            description: 'A short name, such as "Seats" or "Attendance".',
          }),
          value: RecordFact.fields.value.annotate({
            description: 'Such as "Sec 112, Row F, 4 seats" or "9 of 14 games this season".',
          }),
          source: RecordFact.fields.source.annotate({
            description: 'The system it came from, such as "Jump" or "Snowflake".',
          }),
        }),
      )
        .check(Schema.isMaxLength(6))
        .annotate({
          description:
            "Up to 6 facts about the customer from systems other than Dynamics 365. Replaces the previous facts. Leave out what you did not find; never guess.",
        }),
    ),
  }),
  success: LinkRecordResult,
  failure: RecordToolError,
  dependencies,
})
  .annotate(Tool.Title, "Link record to thread")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutRecords);

const UnlinkRecordTool = Tool.make("unlink_record", {
  description: "Remove a record link from a thread. The record itself is not changed.",
  parameters: RecordTargetInput,
  success: UnlinkRecordResult,
  failure: RecordToolError,
  dependencies,
})
  .annotate(Tool.Title, "Unlink record from thread")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutRecords);

const ListThreadRecordsTool = Tool.make("list_thread_records", {
  description: "List the business records linked to a thread.",
  parameters: Schema.Struct({ threadId: RecordTargetInput.fields.threadId }),
  success: ListThreadRecordsResult,
  failure: RecordToolError,
  dependencies,
})
  .annotate(Tool.Title, "List thread records")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutRecords);

export const RecordsToolkit = Toolkit.make(LinkRecordTool, UnlinkRecordTool, ListThreadRecordsTool);
