# Garage GP

Home race nights with a Hot Wheels id Race Portal, now that the official app is gone.

- **Phone** (Chrome on Android): `index.html` connects to the portal over Bluetooth and runs the race. Add `?demo` to try it without a portal.
- **TV**: `tv.html` shows the scoreboard. Enter its code on the phone.
- `test.html` shows raw portal messages.

It supports portals with the newer firmware (service `af0a6ec7-0001-000a-…`). Racer names and scores stay on the phone and TV.

Run the tests with `node --test`. Unofficial; not affiliated with Mattel.
