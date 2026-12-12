# GMAT Coach (phone)

Exam-style GMAT questions on your phone, one at a time, every time you open a distracting app.
It's the phone version of the GMAT question gates in the Locked Blocker Chrome extension: same
questions, same trap explanations, same mistake log and review schedule.

- **One question:** `index.html`. Answer it, read the review, go back to your app.
- **Practice set:** `exam.html?mode=practice` (1 hard, 2 medium or 3 easy questions).
- **Progress:** `coach.html` lists skill levels, the GMAT's traps and your mistake log.

Everything you answer is saved in this phone's Safari storage. Nothing is sent anywhere.

## Pop a question up when you open an app (iPhone)

**1. Make the shortcut.** In the Shortcuts app, tap **+** and add these actions in order:

1. **Get File** – turn off "Show Document Picker", path `gmat-last.txt`, turn off "Error If Not Found".
2. **If** – *File* *has any value*:
   - **Get Dates from** *File*
   - **Get Time Between Dates** – from *Dates* to *Current Date*, in **Minutes**
   - **If** – *Time Between Dates* *is less than* `5` → **Stop This Shortcut** → **End If**
3. **End If**
4. **Text** – *Current Date*
5. **Save File** – *Text*, turn off "Ask Where to Save", path `gmat-last.txt`, turn on "Overwrite If File Exists".
6. **Open URLs** – `https://bereketbarkley27.github.io/gmat-coach/`

Name it **GMAT question**. The `5` is the quiet gap in minutes: after a question pops up, it
won't pop up again for 5 minutes, so going back to your app doesn't loop. Use `1` for constant
questions or `15` for fewer.

**2. Make the automation.** Shortcuts → **Automation** → **+** → **App** → choose the apps
(Instagram, YouTube, TikTok, Messages, Safari…) → **Is Opened** → **Run Immediately** → **Next** →
**Run Shortcut** → *GMAT question*.

**3. Optional home screen icon.** Open the site in Safari → Share → **Add to Home Screen**, and
turn **off** "Open as Web App" so it uses the same Safari storage as the pop-ups.

## iPhone app (Xcode)

`ios/GMATCoach.xcodeproj` is a native app with the same questions, plus Apple Screen Time: chosen
apps stay covered until you answer a question right, then open for 5–30 minutes. See
[ios/APP_STORE.md](ios/APP_STORE.md) for putting it on your phone and submitting it.

## Updating

`./sync.sh` copies the shared code and question packs from `../locked-blocker` into the web app and
`ios/Web`, then commit and push. GitHub Pages republishes in about a minute.
