# MacBreeze

MacBreeze is a fan control app for Macs with Apple silicon. It shows your Mac's temperatures, sets the fans by hand or along a temperature curve, and can give each app its own fan setting that starts when the app opens and ends when it quits.

[Website](https://macbreeze.app/) | [Download](https://license.macbreeze.app/download) | [Release notes](https://github.com/nicolafalcier99/macbreeze-site/releases)

![The MacBreeze window, with temperatures and both fans](images/tour-overview.png)

## What it needs

- A Mac with Apple silicon (M1 or later) and macOS 14 Sonoma or later
- A fan. The MacBook Air with Apple silicon and the MacBook Neo have none, so MacBreeze shows their temperatures, for free

## Price

The free version has temperature monitoring, Auto and Manual fan modes, Blast for full speed, overheat protection, two fan profiles and one app automation. Pro adds temperature curves and removes the limits: $15 once for one Mac, or $45 once for up to four. Each Mac starts with 14 days of Pro.

## Guides

- [Set a different fan speed for each app](https://macbreeze.app/fan-speed-per-app.html)
- [How to control fan speed on a MacBook](https://macbreeze.app/control-macbook-fan-speed.html)
- [MacBreeze, Macs Fan Control and TG Pro compared](https://macbreeze.app/compare.html)
- [How MacBreeze works, and what its fan helper can do](https://macbreeze.app/how-it-works.html)

## This repository

It holds the macbreeze.app website and the app's releases. The app's source code isn't here.

The site is plain HTML, CSS and JavaScript with no build step. To look at it on your own Mac, run `python3 -m http.server 8000` and open `http://localhost:8000`. GitHub Pages publishes the `main` branch.

Questions: support@macbreeze.app
