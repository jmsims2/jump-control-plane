# Season-ticket sales workspace

## Problem

A season-ticket account executive's day starts from their book of business: renewals coming due, holders who stopped showing up, and deals that went quiet. It doesn't start from old chats. The first Accounts page only listed records that an agent had already linked to a conversation, so a new rep saw an empty page and had nowhere to start work.

## Workflow

**Pick a customer → do the work right there.** The rep never has to know which system holds what.

1. **One work rail.** The app's only navigation is a single rail of work, grouped by what it needs from the rep: **Waiting on you** (approval, an answer, an error, or an unread result), **Working** (an agent is on it), **Up next** (customers by renewal date and silence), and **Other work** (recent conversations not about a customer). Customers and loose conversations sit side by side. There is no separate thread list, no Accounts column, and no developer view.
2. **Today is the home page.** It asks "What do you want to get done?", counts what's waiting and in progress, and shows the top items to start with.
3. **The customer is the workspace.** Opening a customer opens its conversation in the normal thread view, under a short customer bar: the customer's name, why now, a row of **facts** grouped by the system they came from (Dynamics 365 stage, close date and amount, then what the agent found in Jump or the warehouse), the latest **next step** with a **Do it** button, the plays, and tabs for the customer's other conversations. It opens on the conversation that needs the rep, else the latest. The full record stays in Dynamics, one click away.
4. **Plays send on one click.** Prep my call, Renewal plan, Find better seats, Draft follow-up, Log a call. A play sends into the open conversation. With none open, it starts a new one, titled after the play and the customer, linked to the record, on the project's default model. The server writes the request (`records.startPlay`): the rep reads it with the customer as a chip, and the record's ids and the request for a next step reach the agent as message context, out of sight.
5. **The loop closes on the customer.** The agent sets a one-line next step through `link_record`'s `nextStep`, and up to six facts through its `facts`. Both show on the customer, and **Do it** sends the next step back to the agent.
6. **Snooze or set aside a customer.** From the rail row's menu, the Snooze button on the customer bar, or the palette in a customer's conversation: **Snooze** until a time (the usual presets or a custom time), or **Done for now** until something new happens. They move to collapsed **Snoozed** and **Done for now** groups at the bottom of the rail, each with **Back to my list**. A snooze also snoozes the customer's conversations, and bringing the customer back early wakes them.
7. **Every step names its system.** Agent steps carry a small tag for the system they touched (Dynamics 365, Jump, Snowflake). When a connector action needs approval, the card reads as the business action in that system, such as "Approve in Dynamics 365: Update record", with its fields below.

## Decisions

- **Dynamics is the list and Jump is the depth.** The CRM knows who owns which customer and when each renewal closes, so it drives the worklist. Jump has events, inventory, offers, orders, payment plans and fan history, but no renewal or season-plan record and no suite tool. Plays tell the agent to pull Jump data each time.
- **Facts are what the agent reported, with source and date.** The agent already looks the customer up in Jump and the warehouse during a play, so it reports what it found through `link_record`, and the card shows each fact under its system with an "as of" date. The tool tells the agent to leave out what it did not find.
- **A renewal is an open opportunity.** The opportunity's close date is the renewal deadline, and its value is the plan value.
- **A customer is a contact.** Season-ticket holders are people, and clubs already keep them as contacts. A contact's email is how the agent finds the same fan in Jump, so no separate mapping is needed. An opportunity groups under its customer (`customerid`), whether that is a contact or an account.
- **One rail, not a sidebar plus a page column.** The rail lists work items, not threads or records, so other personas can add their own kinds of item later without another column. A customer with no conversation opens a start page with its plays and an ask box.
- **A customer's conversations stay separate threads.** Thread groups would fit, but they are a Labs setting. Record links already gather a customer's conversations.
- **Snoozing is per customer, not per conversation.** Reps think in customers, a customer can have several conversations, and some have none yet. The state is the rep's own to-do list, kept on their server and never written to Dynamics. The table is created by its service because the fork adds no numbered migrations, so upstream's migrations stay in step.
- **What brings a customer back is decided on the client from live data.** A snooze ends at its time. Done for now ends when the record changes in Dynamics, someone starts work in one of the customer's conversations, or the close date comes within 45 days (only if it wasn't already). Work that needs the rep, such as an approval or a question, shows under Waiting on you even while the customer is set aside. A customer that comes back leads Up next with "Back on your list" until the rep opens it.
- **A play starts on the project's default model,** else the first ready provider's default. It never inherits a model from another conversation.

## Not yet

- **Facts without a conversation.** Facts appear only once an agent has worked the customer. Showing them up front means reading Jump by the contact's email when the rail loads.
- **An eval for `facts`.** The MCP tool-use eval does not cover the records tools or third-party connectors yet.
- **Approvals on plays.** Plays run in the project's default runtime mode, which is full access, so approval cards rarely appear.
- **An MCP tool for plays,** so agents and scheduled tasks can start one. The server service is ready for it.
- **Mobile and the Nitro client:** Today and "Waiting on you" first, then snoozing.
- **Snooze for agents:** an MCP tool, so an agent can snooze a customer until after a call it scheduled. The server service is ready for it.
- **Live snooze sync between devices.** Other devices pick up a snooze within a minute, not instantly.
- **A scheduled morning brief** that writes the day's plan from the same worklist.
- **Plays for other roles:** premium and suite sellers (deals, packages, suite inventory once Jump models it) and group sales (one game, group offers).
