# VAULT changelog

## V1.2 — Local queue and balance guards

- Weekly autopay is now the default. Owners get a one-time warning and can switch a company back to shift reports


- Money actions that hit a worker limit (429) or time out are stored on the device instead of being lost
- A Pending icon sits to the right of the VAULT logo while anything is waiting
- Clicking it opens the pending screen. Keep working uses the data already stored on the device
- If the tab is idle for 2 minutes, or you leave and come back, the pending screen asks you to keep the tab open
- A short ping plays when a stored action uploads
- If the worker does not answer, new money actions pause so the same payment cannot be sent twice
- The device refuses a payment that would go below zero once pending payments are counted
- The server applies a queued list in order and stops at the first payment that would go negative
- On sign-in the device stores the account tab, account management, company previews, the first 3 gigs with their overview pages, and the pay list
- Admins also store the city money-in-motion report
- Overlord has a queue check button and a code lookup that explains each code in plain English

## V1.1 — UTC payday and shift reports

- Workers submit a same-day UTC shift report (hours + short description)
- Reports are auto-approved and visible to the company owner
- Approved hours pay at 00:00 UTC: hours × hourly rate
- Owners can reject a report; a paid report is clawed back and can put the citizen in debt
- Page gradient now starts at the darkest color

## V1 — Official Launch

- Citizen login with Discord verification
- Company applications, owner and worker overviews
- Contracts, job invites, and city ledger tools
- Overlord admin roster and audit log

### Suggestions added by Vidiaville's own civilians

- None so far lmao
