# Choo Choo workout tracker

iPhone web app for the CHOO CHOO sheet. It reads your history from the **Training Plan** tab (read only) and writes everything to the **Claude Testing** tab.

## What it does

- **Week and month calendar.** Shows what's in Training Plan and anything planned or logged in the app.
- **Plan a session.** Pick a day, AM/PM and type. "Copy last Push" pulls the exercises and variations from your most recent push day (or an older one).
- **Workout mode.** Each set shows last time's numbers next to the weight and reps boxes. A ▲ / = / ▼ shows up as you type. Tap a "last" cell to fill it.
- **Machine swaps.** Change the variation, or open "Swap machine", and the card switches to the last time you used that machine. If you've never used it, it still shows the last time you did that exercise on anything.
- **Exercise history.** Tap an exercise name to see every time you've done it, filtered by variation.
- **Offline safe.** Every keystroke saves to the phone first and syncs to the sheet when it can.

## Claude Testing tab format

One row per set, so it's easy to filter or pivot later.

| Date | Session | Workout Type | Miles | Order | Exercise | Variation | Set | Weight | Reps | Notes | Updated |
|---|---|---|---|---|---|---|---|---|---|---|---|

A row with no Exercise is the session itself (type, miles, notes).

## One-time setup (needs a computer, about 15 minutes)

### 1. Google Cloud OAuth client

1. Go to https://console.cloud.google.com and create a project called `choo-choo`.
2. APIs & Services > Library > enable **Google Sheets API**.
3. APIs & Services > OAuth consent screen: External, app name `Choo Choo`, your email as support and developer contact. Add yourself under **Test users**. Leave it in Testing.
4. APIs & Services > Credentials > Create credentials > OAuth client ID > **Web application**.
   - Authorized JavaScript origins: `https://pdxaaronbaker.github.io` and `http://localhost:8765`
   - Authorized redirect URIs: `https://pdxaaronbaker.github.io/choo-choo/` and `http://localhost:8765/`
5. Copy the client ID into `config.js` (`clientId: '...'`).

Google will show an "unverified app" warning the first time. That's expected for a personal app in Testing mode: Advanced > Go to Choo Choo.

### 2. Host on GitHub Pages

Push this folder to a repo named `choo-choo`, then Settings > Pages > Deploy from branch `main` / root. The app lives at `https://pdxaaronbaker.github.io/choo-choo/`.

### 3. Add to iPhone

Open the URL in Safari > Share > Add to Home Screen.

## Run locally

```
python3 -m http.server 8765
```

Open http://localhost:8765/?demo=1 for demo mode (sample data, nothing touches Google).

## Tests

```
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/core.test.js
```

`tests/ui.html` runs the main flow in demo mode in a browser.

## Notes

- Sign-in lasts about 1 hour. After that the app sends you back through Google (usually one tap). Nothing is lost, since edits are saved on the phone first.
- Before each push, run `python3 release.py` so phones load a matching set of files.
- To switch to writing the real tab later, change `appTab` in `config.js`. The app refuses to run if `appTab` and `sourceTab` are the same.
