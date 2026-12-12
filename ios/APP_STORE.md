# GMAT Coach for iPhone: from here to the App Store

The project is `ios/GMATCoach.xcodeproj`: the app plus three Screen Time extensions (the covering
screen, its button, and the timer that covers an app again). It builds for the simulator with no
account. Everything below needs your Apple Developer Program membership.

## 1. One-time setup (about 20 minutes, plus Apple's wait)

1. **Enroll** at developer.apple.com/programs ($99/year). Approval usually takes a day or two.
2. **Sign Xcode in**: Xcode › Settings › Accounts › **+** › Apple ID.
3. **Pick your team**: open the project, select each of the 4 targets (GMATCoach,
   ShieldConfiguration, ShieldAction, ActivityMonitor) › Signing & Capabilities › Team. Xcode
   registers the bundle IDs and the App Group `group.com.bereketbarkley27.gmatcoach` for you.
4. **Ask Apple for the Screen Time entitlement for distribution**: developer.apple.com/contact/request/family-controls-distribution.
   Request it for **all four** bundle IDs:
   - `com.bereketbarkley27.gmatcoach`
   - `com.bereketbarkley27.gmatcoach.ShieldConfiguration`
   - `com.bereketbarkley27.gmatcoach.ShieldAction`
   - `com.bereketbarkley27.gmatcoach.ActivityMonitor`

   Suggested description: *GMAT Coach helps people studying for the GMAT replace distracting app
   use with practice. Users choose apps in FamilyActivityPicker; those apps are shielded until the
   user answers a practice question correctly, then unshielded for a few minutes. Individual
   authorization only; no data leaves the device.*

   Until Apple approves it you can still run the app on your own iPhone from Xcode (development
   builds have the entitlement); you just can't upload to the App Store yet.

## 2. Put it on your phone

Plug in your iPhone (turn on Settings › Privacy & Security › Developer Mode the first time), pick it
as the run destination in Xcode, press **Run**. In the app: **Allow Screen Time access** › **Choose
apps** › open one of those apps › tap **Answer a question** › tap the notification › get it right.

The Screen Time parts can't be tested in the simulator; they only work on a real iPhone.

## 3. App Store Connect listing

Create the app at appstoreconnect.apple.com › Apps › **+** › New App (bundle ID
`com.bereketbarkley27.gmatcoach`, SKU `gmatcoach`).

| Field | Value |
| --- | --- |
| Name | GMAT Coach |
| Subtitle | Practice before your apps open |
| Category | Education (secondary: Productivity) |
| Price | Free |
| Age rating | 4+ (no objectionable content) |
| Privacy policy URL | https://bereketbarkley27.github.io/gmat-coach/privacy.html |
| Support URL | https://github.com/BereketBarkley27/gmat-coach |
| App Privacy | Data Not Collected |
| Encryption | No (already set in the app's Info.plist) |
| Screenshots (6.9") | `ios/AppStore/screenshots/*.jpg` (1320 × 2868) |

**Keywords** (100 characters max):
`gmat,mba,quant,verbal,data insights,study,focus,screen time,practice,test prep,business school`

**Description:**

> Turn the urge to scroll into GMAT practice.
>
> Pick the apps that eat your study time. Each time you open one, it stays covered until you answer
> a GMAT-style question correctly, then it opens for a few minutes. Miss it and you'll see exactly
> which trap caught you, how to beat it next time, and another question.
>
> • Every question format: Problem Solving, Data Sufficiency, Critical Reasoning, Reading
>   Comprehension, Table Analysis, Graphics Interpretation, Two-Part Analysis and Multi-Source
>   Reasoning
> • Laid out like the real exam, with the clock and question count
> • A catalog of 32 common GMAT traps, with how often each one still catches you
> • Skill levels per question type, adaptive difficulty, and missed questions that come back on a
>   review schedule
> • Choose how long an app stays open after a right answer: 5, 10, 15 or 30 minutes
> • No account, no ads, nothing leaves your phone
>
> Questions are original practice items. GMAT™ is a trademark of the Graduate Management Admission
> Council (GMAC), which doesn't endorse this app.

**Notes for App Review:**

> GMAT Coach uses the Family Controls framework with individual authorization. To review: tap
> "Allow Screen Time access", then "Choose apps" and pick any app. Open that app; a shield appears.
> Tap "Answer a question", then the notification. Answer correctly (the review screen explains the
> answer) and the chosen app opens for the selected number of minutes. "Answer one question",
> "Practice a set" and "Progress and mistakes" work without Screen Time access.

## 4. Upload

Set the run destination to **Any iOS Device (arm64)** › Product › **Archive** › Distribute App ›
App Store Connect › Upload. When the build appears in App Store Connect (10–30 minutes), attach it
to version 1.0 and **Submit for Review**.

## Risks to know about

- **The name.** "GMAT" is GMAC's trademark. Apple may ask for proof of permission or a rename. If
  that happens, a fallback like "Prep Pause: GMAT Practice" usually clears review, since "GMAT" then
  only describes what the app is for.
- **Screen Time approval** is at Apple's discretion and can take a few weeks.
- **Content:** 46 starter questions. Ask Claude to "add a question pack" to grow it; run
  `./sync.sh` in `gmat-coach/` and the app and web app both pick it up.
