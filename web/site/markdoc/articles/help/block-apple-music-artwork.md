---
title: 'How to Block Album Artwork in Apple Music on iPhone'
products: [blocker]
platforms: [ios, ipados]
description:
  'Gertrude for iOS can now block all album artwork, images, music videos, and embedded
  Apple TV content from within the Apple Music app, allowing kids to listen to music
  without being exposed to inappropriate imagery.'
---

{% .lead .mb-12 %} **TL;DR:** Gertrude for iOS (iPhone and iPad) can now block all album
artwork, images, music videos, and embedded Apple TV content from within the **Apple
Music** app, allowing kids to listen to music without being exposed to inappropriate
imagery.

{% image src="lockdown-iphone/apple-music-before-after.png" alt="..." /%}

## How it works

[Gertrude](https://apps.apple.com/us/app/gertrude-blocker/id6736368820) is a **free** app
that can block content selectively, even inside other apps. I'm a computer programmer and
dad, and I [built the app originally](/help/iphone-ipad/block-gif-search-in-messages) to
fix a loophole in Screen Time introduced in iOS 17&mdash;Apple removed the ability for
parents to block the GIF search #images feature in the built-in texting app, exposing
millions of kids to inappropriate content. Gertrude started by blocking those GIFs and has
grown to support 10 different types of blocking.

In the 2 years since it was released, we've added support for blocking:

- User images inside Apple Maps (a surprising gateway to pornography)
- Spotify Album artwork and videos
- App store images and videos
- AI features
- Many common ads within apps

I also built the app to allow me to immediately roll out new blocking rules when Apple
made updates, or in response to user requests. So when two users reached out within a few
weeks asking if I could block images and videos in Apple Music, I was able to create a new
block group.

## How to use

If you haven't installed Gertrude yet, just download it from the
[App Store](https://apps.apple.com/us/app/gertrude-blocker/id6736368820) and run through
the setup. You'll be able to choose which block groups to enable during onboarding,
including the new Apple Music one&mdash;all groups are enabled by default.

If you already have Gertrude installed, it's a little more involved. Because we don't want
to silently change behavior for families that are already relying on the app, new block
groups are **opt-in for existing users**&mdash;the Apple Music group won't turn on
automatically when you update.

**If you have a connected Gertrude account** (it's free&mdash;more on that below), you can
enable the Apple Music block group directly from the
[Gertrude account site](https://account.gertrude.app) without touching the app at all. Go
to **People**, click **Settings** for your child, and choose the **iPhone/iPad** tab. Then
turn on **Apple Music** under **Blocked Groups** for their device, and click **Save
Changes**:

{% image src="lockdown-iphone/apple-music-connected.png" alt="The Blocked Groups for a connected iPhone in the Gertrude account site, with an arrow pointing to Apple Music" /%}

**If you don't have a connected account**, the quickest path is to delete the app and
reinstall it. That sounds more drastic than it is&mdash;there's no stored data to lose.
You'll just run through the two-minute setup again and choose Apple Music blocking when it
appears in the list. While you're at it, I'd encourage you to connect a free Gertrude
account during setup. It takes about a minute and means you'll be able to enable new block
groups like this one from the website going forward, without having to reinstall. (I
really need to write a dedicated post about the free connected account feature&mdash;it
unlocks a lot. I'll do that soon.)

## What else should we block?

This feature came directly from two different parents reaching out asking for it. I'm
genuinely interested in hearing what other things you'd like to block on your kid's
device&mdash;if you've found a gap that Gertrude doesn't cover,
[send me a message](/contact). No promises, but I read everything and I've shipped several
features because a single person asked.
