# Season-ticket routines

## Problem

Plays only run when the rep clicks one, one customer at a time. The rep should start the day with the work already done for the customers that need them.

## What's built

**Prep tomorrow.** The Tomorrow card on Today lists tomorrow's to-dos and has a switch that preps them each weeknight at a time the rep picks. Each run starts the suggested play on each customer, so the results wait under "Waiting on you" in the morning, and it writes a short brief.

- The routine is an ordinary scheduled task under a fixed id, so it also shows in Settings → Scheduled tasks. Its agent uses two records tools: `list_todos` (the day's customers, ranked, each with a reason and a suggested play) and `start_play`.
- Tomorrow's list uses the rail's rules: a snooze that ends, a next step, a renewal closing within 45 days, or 14 quiet days. It skips customers already being worked, set aside, or worked in the last 18 hours.
- Customers are Dynamics contacts. The contact's email is how plays find the fan in Jump.
- A prepped customer isn't prepped again until the rep replies in its conversation or its Dynamics record changes.
- The routine catches up: a run missed while the computer slept happens once when it wakes. Scheduled tasks can opt in with `catchUp` on a fixed-time schedule.
- The brief conversation stays out of the rail's Other work unless it needs the rep; Open brief on the Tomorrow card opens it.

## Decisions

- **The app owns the schedule; Jump is asked live.** Jump's own scheduled tasks start fresh each run, can't take a list or call out, and have no output another system can read back.
- **To-dos, not a whole-book sweep.** Asking Jump about every holder each night is heavy, and fan data doesn't change that fast.
- **Picking customers is deterministic; the agent only runs the plays.** That keeps the list the same as the rail and testable.

## Next

- **An eval for `list_todos` and `start_play`,** with the other records tools. Needs an Anthropic key to run.
- **Mobile and Nitro:** the Tomorrow card.
- **Event-driven prep.** "48 hours before each home game, prep holders with unused tickets." That needs Jump to call a webhook or expose run output; the app already accepts webhook-triggered tasks.
- **Routines for other personas,** as presets next to plays.
- **Parked: a whole-book Jump signal sweep** (attendance drop-off, resale listings, missed payments) that ranks the book. Revisit if to-do prep proves out.
