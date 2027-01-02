# Event registration: the general version

One copy of `Registration.gs` per event, pasted into that event's own Google Sheet. One website page for every event (`public/r`).
Event details live in the sheet's Event, Passes and Questions tabs. No event should ever need a code change.

## Set up a new event
1. Make a new Google Sheet. Open Extensions > Apps Script, delete what is there, paste all of `Registration.gs`, save.
2. Choose `setup` at the top, press Run, and allow the permissions.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the address ending in `/exec`.
4. Back in the sheet, reload the page. Fill in Event (paste the address into "Web app link"), Passes and Questions.
5. Registration menu > Check everything now. Fix every red row. Your page address is in that list.
6. With Test mode TRUE: register, click the person in Registrations, then Registration > Test mode > Pretend the selected person paid.
7. Before real people: Clear test data, set Test mode to FALSE, type the bKash balance.

## Approving an event
An event that is not in `public/r/events.json` shows "Preview only, don't send money". To approve one, add
`"short-name": "<the id between /s/ and /exec>"`. Its address becomes `.../r/?e=short-name`. Check who the organiser is first:
the page asks people to send money to the number in that sheet.

## Files
`script/` source, joined by `build.sh` into `Registration.gs`. `tests/` runs with `node product/tests/product.test.js` (fake Google services, two made-up events).

## Not in this version yet
Entrance scanner, the phone app's setup by QR, and Nagad payments read automatically (they go to a person).
