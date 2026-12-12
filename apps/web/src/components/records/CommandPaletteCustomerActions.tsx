import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, CircleCheckIcon, ClockIcon } from "lucide-react";

import { useClientSettings } from "~/hooks/useSettings";

import {
  ADDON_ICON_CLASS,
  ITEM_ICON_CLASS,
  type CommandPaletteActionItem,
  type CommandPaletteSubmenuItem,
} from "../CommandPalette.logic";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets } from "../Sidebar.snooze";
import { customerOf, customerOfThread, customerSnoozePresets } from "./accountsWorkspace.logic";
import { useCustomerSnooze } from "./useCustomerSnooze";
import { useWorkList } from "./useWorkList";

/** Snooze or set aside the customer of the open conversation, from the palette. */
export function useCommandPaletteCustomerActions(
  threadRef: ScopedThreadRef | null,
): Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { list, environmentId, now } = useWorkList();
  const item = threadRef === null ? null : customerOfThread(list, threadRef);
  const { allowed, snooze, unsnooze } = useCustomerSnooze(item, environmentId);
  if (item === null || environmentId === null || !allowed) return [];

  const customer = customerOf(item);
  const presets = customerSnoozePresets(
    resolveSnoozePresets(new Date(now), timestampFormat, environmentId, m),
  );
  const snoozeTitle = gt`Snooze ${{ customer }}`;
  const items: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [];
  if (item.snooze !== null && item.snooze.kind !== "back") {
    items.push({
      kind: "action",
      value: "customer:unsnooze",
      searchTerms: [customer, "unsnooze", "wake"],
      title: gt`Put ${{ customer }} back on my list`,
      icon: <AlarmClockOffIcon className={ITEM_ICON_CLASS} />,
      run: unsnooze,
    });
  }
  items.push({
    kind: "submenu",
    value: "customer:snooze",
    searchTerms: [customer, "snooze", "later"],
    title: snoozeTitle,
    icon: <ClockIcon className={ITEM_ICON_CLASS} />,
    addonIcon: <ClockIcon className={ADDON_ICON_CLASS} />,
    groups: [
      {
        value: "customer:snooze",
        label: snoozeTitle,
        items: [
          ...presets.map((preset): CommandPaletteActionItem => ({
            kind: "action",
            value: `customer:snooze:${preset.id}`,
            searchTerms: [],
            title: preset.label,
            description: preset.whenLabel,
            icon: null,
            run: async () => {
              const choice = pickSnoozePreset(
                presets,
                preset.id,
                timestampFormat,
                environmentId,
                m,
              );
              if (choice) await snooze(choice.snoozedUntil, choice.whenLabel);
            },
          })),
          {
            kind: "action",
            value: "customer:snooze:custom",
            searchTerms: [],
            title: gt`Custom…`,
            icon: null,
            run: async () => {
              const choice = await requestCustomSnooze();
              if (choice) await snooze(choice.snoozedUntil);
            },
          },
        ],
      },
    ],
  });
  if (item.snooze?.kind !== "done") {
    items.push({
      kind: "action",
      value: "customer:done",
      searchTerms: [customer, "done", "dismiss"],
      title: gt`Mark ${{ customer }} done for now`,
      icon: <CircleCheckIcon className={ITEM_ICON_CLASS} />,
      run: () => snooze(null),
    });
  }
  return items;
}
