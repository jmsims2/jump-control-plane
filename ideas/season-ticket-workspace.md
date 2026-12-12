# Season-ticket sales workspace

## Problem

A season-ticket account executive's day starts from their book of business: renewals coming due, holders who stopped showing up, and deals that went quiet. It doesn't start from old chats. The first Accounts page only listed records that an agent had already linked to a conversation, so a new rep saw an empty page and had nowhere to start work.

## Workflow

**Pick a customer → do the work right there.** The rep never leaves Accounts for account work, and never has to know which system holds what.

1. **Today.** The left column lists customers, not CRM records, each with the one reason to act now:
   - **Waiting on you:** a conversation needs approval or an answer, stopped with an error, or finished and hasn't been read.
   - **Renewals due:** closes within 45 days, soonest first.
   - **Going quiet:** no change in Dynamics and no conversation for 14 days, longest silence first.
   - **Your book:** everything else.
2. **The customer is the workspace.** The right side is the customer's conversation itself, with the full chat and composer, under a short header: the customer's name, why now, the latest **next step** with a **Do it** button, the plays, and tabs for the customer's other conversations. It opens on the conversation that needs the rep, else the latest. Stage, owner and amount stay in Dynamics, one click away.
3. **Plays send on one click.** Prep my call, Renewal plan, Find better seats, Draft follow-up, Log a call. A play sends into the open conversation. With none open, it starts a new one, titled after the play and the customer, linked to the record, on the project's default model. The server writes the request (`records.startPlay`): the rep reads it with the customer as a chip, and the record's ids and the request for a next step reach the agent as message context, out of sight.
4. **The loop closes on the customer.** The agent sets a one-line next step through `link_record`'s `nextStep`. It shows on the customer, and **Do it** sends it back to the agent.

## Decisions

- **Dynamics is the list and Jump is the depth.** The CRM knows who owns which customer and when each renewal closes, so it drives the worklist. Jump has events, inventory, offers, orders, payment plans and fan history, but no renewal or season-plan record and no suite tool. Plays tell the agent to pull Jump data each time. Nothing is cached.
- **A renewal is an open opportunity.** The opportunity's close date is the renewal deadline, and its value is the plan value.
- **Account work happens in Accounts, everything else in the thread view.** The chat is the same one embedded in workflow runs, so approvals, questions and results work in both places, and the thread still opens on its own from the sidebar.
- **A customer's conversations stay separate threads.** Thread groups would fit, but they are a Labs setting. Record links already gather a customer's conversations.
- **A play starts on the project's default model,** else the first ready provider's default. It never inherits a model from another conversation.

## Not yet

- **Jump facts on the account card:** seats, location, attendance trend and spend. These need a mapping from a Dynamics account to a Jump fan. Candidates are a Jump fan ID on the account, or a match by email.
- **An MCP tool for plays,** so agents and scheduled tasks can start one. The server service is ready for it.
- **Mobile and the Nitro client:** Today and "Waiting on you" first.
- **A scheduled morning brief** that writes the day's plan from the same worklist.
- **Plays for other roles:** premium and suite sellers (deals, packages, suite inventory once Jump models it) and group sales (one game, group offers).
