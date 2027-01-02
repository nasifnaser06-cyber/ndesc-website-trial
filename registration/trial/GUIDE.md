# NESS X trial: set it up and test it

Everything here is separate from the real system: its own sheet, app, website and pass numbers (from NESSX-90000).
Trial emails say [TRIAL]. Use only your own details and your testers', with their permission.

**Use your own Gmail, not the club's.** The club account's daily emails then stay free for real use.

## 1. The trial sheet (10 minutes)

1. Open https://sheets.new and name it **NESS X TRIAL registrations**.
2. Extensions > Apps Script. Delete what is there, paste all of `Trial-Registration.gs`, and save.
3. Choose `setup` at the top and press Run. Allow the permissions. Google warns that the app is not verified, because you made it: Advanced > Go to project.
4. Back in the sheet, open **Settings**. Type the bKash number that will receive test money. Start it with an apostrophe (`'017...`) so the first 0 stays.
5. In Apps Script: Deploy > New deployment > Web app. Execute as **Me**, access **Anyone**. Copy the address that ends in `/exec`.
6. Reload the sheet. A **NESSX** menu appears.

## 2. Connect the trial website (2 minutes)

1. Open https://github.com/nasifnaser06-cyber/ndesc-website-trial/edit/main/content/site.ts
2. Find `endpoint: null as string | null,` and change `null` at the start to your address in quotes:
   `endpoint: "https://script.google.com/macros/s/.../exec" as string | null,`
3. Commit. After a few minutes the form works at
   https://nasifnaser06-cyber.github.io/ndesc-website-trial/ness/register/

## 3. First test, with no money

1. Register for a solo pass. Use your own email and the TrxID `TEST123456`. The page says it is matching your payment.
2. In the sheet: NESSX > **TRIAL: pretend a payment arrived**. Type `10, <the number you paid from>, TEST123456`.
3. Your row turns Verified and the [TRIAL] pass arrives by email.

## 4. The trial app (5 minutes)

1. Send `NESSX-Trial-2.3.apk` to the phone that holds the bKash number, and install it. The orange icon is the trial app. It can sit next to the real one.
2. Allow SMS, notifications, running in the background and **notification access**. Notification access is only used to wake the app: it never reads what a notification says.
3. Paste the `/exec` address and the **SMS key** from Settings. Tap **Save and check**. It should say Connected.
4. Send a real 10 Tk from another phone, register with that TrxID, and watch the pass arrive.

If the real NESSX Payments app is on the same phone and switched on, it also sends this payment to the real sheet. Switch it off while testing.

## 5. The trial scanner (10 minutes)

1. Make a second sheet called **NESS X TRIAL check-in**. Paste `Trial-CheckIn.gs` into its Apps Script, save, and run `setup`.
2. In its Settings, paste the address of the trial registration sheet into **Registration sheet link**.
3. Deploy it as a web app the same way. Paste its `/exec` address into **Web app link**.
4. Reload, then NESS X check-in > **Show the scanner link**. Open that link on a phone.

## Testing for free, every time

| What you changed | Free test |
| --- | --- |
| Anything in the script | Sheet: NESSX > **TRIAL: test everything (free)**. 21 checks with pretend people and payments, which it then deletes. Sends no email. Results are in the **Test results** tab |
| The website form, or the email's look | Register, then NESSX > **TRIAL: pretend a payment arrived** |
| The app | App: **Send a test payment now**. It makes a TrxID and copies it. Register with that TrxID and number |
| The app on a sleeping phone | App: **Send one in 10 minutes**, then lock the phone. The app's **What happened** list then shows when the phone really woke it |
| The fake-payment check | NESSX > **Type the bKash balance** (any amount), then NESSX > **TRIAL: pretend a FAKE payment** |
| Reading real SMS | Save your number in the app, then text the payment phone from it: `TEST 10 TEST123456`. Costs one normal SMS |

Use a new TrxID each time. Send real money only once, as the last check before going live.

## 6. What to test

Trial prices: solo 10 Tk, team 20 Tk each.

| Test | What should happen |
| --- | --- |
| Solo: register, then pay | Verified, one email |
| Solo: pay, then register | Verified straight away |
| Pay 5 Tk instead of 10 | Needs review, and a "checking your payment" email |
| Use the same TrxID from another phone number | Needs review |
| Team of 2 with one 40 Tk payment, same phone number, different names | Two IDs and two emails |
| Team member gives the wrong "number the payment came from", and nobody gives the right one | Stays Waiting |
| Free online pass | Verified at once |
| Type `gmial.com` | The form asks "Did you mean gmail.com?" |
| Check my registration, tick "Email my pass again" twice | One extra email, then "sent recently" |
| Phone offline, pay, then back online | The app sends the SMS by itself |
| Scan a pass twice | Green, then amber |
| Scan a QR that holds only `NESSX-90000` | Not registered |
| Type `NESSX-90000` in the scanner | Found, with "check the name on their student ID card" |
| Set Registration open to FALSE | The form is refused |

## 7. Afterwards

Delete both trial sheets, uninstall the app, and set the endpoint back to `null`.
The trial app was signed with a throwaway key, so a newer trial version needs the old one uninstalled first.
