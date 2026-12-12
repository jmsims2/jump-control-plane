import type { EnvironmentId } from "@t3tools/contracts";
import { T, useMessages } from "gt-react";
import { AlarmClockOffIcon, CircleCheckIcon, ClockIcon } from "lucide-react";
import { useState, type ReactElement } from "react";

import { useClientSettings } from "~/hooks/useSettings";

import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets, type SnoozePreset } from "../Sidebar.snooze";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { customerSnoozePresets, type WorkItem } from "./accountsWorkspace.logic";
import { useCustomerSnooze } from "./useCustomerSnooze";

/** Snooze a customer, mark them done for now, or bring them back; `trigger` opens it. */
export function CustomerSnoozeMenu({
  item,
  environmentId,
  trigger,
}: {
  item: WorkItem;
  environmentId: EnvironmentId;
  trigger: ReactElement;
}) {
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { allowed, snooze, unsnooze } = useCustomerSnooze(item, environmentId);
  const [presets, setPresets] = useState<ReadonlyArray<SnoozePreset>>([]);
  const setAside = item.snooze !== null && item.snooze.kind !== "back";

  return (
    <Menu
      onOpenChange={(open) => {
        if (open) {
          setPresets(
            customerSnoozePresets(
              resolveSnoozePresets(new Date(), timestampFormat, environmentId, m),
            ),
          );
        }
      }}
    >
      <MenuTrigger render={trigger} />
      <MenuPopup align="end">
        {setAside ? (
          <MenuItem disabled={!allowed} onClick={() => void unsnooze()}>
            <AlarmClockOffIcon />
            <T context="menu item: return a set-aside customer to the work list">Back to my list</T>
          </MenuItem>
        ) : null}
        <MenuSub>
          <MenuSubTrigger disabled={!allowed}>
            <ClockIcon />
            <T context="menu item: hide a customer until a chosen time">Snooze</T>
          </MenuSubTrigger>
          <MenuSubPopup>
            {presets.map((preset) => (
              <MenuItem
                key={preset.id}
                onClick={() => {
                  const choice = pickSnoozePreset(
                    presets,
                    preset.id,
                    timestampFormat,
                    environmentId,
                    m,
                  );
                  if (choice) void snooze(choice.snoozedUntil, choice.whenLabel);
                }}
              >
                {preset.label}
                <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
              </MenuItem>
            ))}
            {presets.length > 0 ? <MenuSeparator /> : null}
            <MenuItem
              onClick={async () => {
                const choice = await requestCustomSnooze();
                if (choice) void snooze(choice.snoozedUntil);
              }}
            >
              <T>Custom…</T>
            </MenuItem>
          </MenuSubPopup>
        </MenuSub>
        {item.snooze?.kind === "done" ? null : (
          <MenuItem disabled={!allowed} onClick={() => void snooze(null)}>
            <CircleCheckIcon />
            <T context="menu item: hide a customer until something new happens with them">
              Done for now
            </T>
          </MenuItem>
        )}
      </MenuPopup>
    </Menu>
  );
}
