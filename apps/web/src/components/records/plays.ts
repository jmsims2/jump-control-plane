import type { RecordPlayId } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";
import {
  ArmchairIcon,
  ClipboardListIcon,
  MailIcon,
  NotebookPenIcon,
  PhoneIcon,
  type LucideIcon,
} from "lucide-react";

export interface Play {
  readonly id: RecordPlayId;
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
