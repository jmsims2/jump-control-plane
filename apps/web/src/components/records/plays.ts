import type { RecordDetail, ThreadRecordKey } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";
import {
  ArmchairIcon,
  ClipboardListIcon,
  MailIcon,
  NotebookPenIcon,
  PhoneIcon,
  type LucideIcon,
} from "lucide-react";

export type PlayId = "prep" | "renewal" | "seats" | "followUp" | "logCall";

export interface Play {
  readonly id: PlayId;
  readonly label: string | Msg;
  readonly Icon: LucideIcon;
}

export const PLAYS: ReadonlyArray<Play> = [
  {
    id: "prep",
    label: msg({ context: "sales play: get ready for a call" })`Prep my call`,
    Icon: PhoneIcon,
  },
  { id: "renewal", label: msg("Renewal plan"), Icon: ClipboardListIcon },
  {
    id: "seats",
    label: msg({ context: "sales play: suggest better seats" })`Find better seats`,
    Icon: ArmchairIcon,
  },
  { id: "followUp", label: msg("Draft follow-up"), Icon: MailIcon },
  {
    id: "logCall",
    label: msg({ context: "sales play: record a call in the CRM" })`Log a call`,
    Icon: NotebookPenIcon,
  },
];

interface PlayTarget {
  readonly record: ThreadRecordKey & { readonly title: string };
  readonly detail: RecordDetail | null;
}

// Agent-facing text stays English (see docs/internals/14_i18n.md). The first line is what the rep
// reads in the conversation; the record line after it is for the agent.
function recordLine({ record }: PlayTarget): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- sent to the agent, which reads English
  return `Dynamics 365 ${record.entity} "${record.title}" (${record.entity}id ${record.id}). When you finish, call link_record with a one-line nextStep.`;
}

const ASKS: Record<PlayId, (customer: string) => string> = {
  prep: (customer) =>
    `Prep me for a call with ${customer}: where the relationship stands, renewal risk, and three talking points. Use their season ticket plan, attendance and spend from Jump, and recent activity from Dynamics.`,
  renewal: (customer) =>
    `Build a renewal plan for ${customer}: churn risk and why, the offer to make (same seats, seat move, payment plan or upgrade), and the next three steps. Use Jump and Dynamics. Don't change anything in Jump without asking me.`,
  seats: (customer) =>
    `Find better seats for ${customer} next season: the top three options that fit their group, with price differences. If I pick one, stage a hold for me to approve.`,
  followUp: (customer) =>
    `Draft a short, personal follow-up email to ${customer} with one clear ask, based on our latest activity and their season ticket history. Don't send it.`,
  logCall: (customer) =>
    `Log my call with ${customer} in Dynamics, and update the opportunity's stage or close date if my notes call for it. Ask me for my notes first.`,
};

const customer = ({ record, detail }: PlayTarget) => detail?.account ?? record.title;

export function playPrompt(play: PlayId, target: PlayTarget): string {
  return `${ASKS[play](customer(target))}\n\n${recordLine(target)}`;
}

/** A question the rep typed about a customer, with the record the agent needs. */
export function askPrompt(question: string, target: PlayTarget): string {
  return `${question.trim()}\n\n${recordLine(target)}`;
}

/** Carries out the next step a conversation left on the customer. */
export function nextStepPrompt(step: string, target: PlayTarget): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- sent to the agent, which reads English
  return `Do the next step for ${customer(target)}: ${step}\n\n${recordLine(target)}`;
}
