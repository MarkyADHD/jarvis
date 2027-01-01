<img src="build/icon.png" width="140" alt="Jarvis logo: a smirking face inside the arc reactor">

# JARVIS v3

**A personal AI assistant with an Iron Man HUD, a real voice, and hands on your PC.**

Created by **MarkyADHD**. Tested by **TreeLoc**.

![Jarvis on a desktop PC: the arc reactor over a glowing floor, with glass panels for the PC, memory and chat](docs/images/hud.jpg)

Jarvis v3 is a desktop app for Windows (Electron) with Claude as the brain, or any local AI model on your PC. It replaces the old Python Jarvis.

**[Download the latest version](../../releases/latest)** or see [what you'll need](#what-youll-need) first.

**[❤️ Support me](#support-me)** if you'd like to help keep Jarvis going.

*Every picture here is the real interface showing made-up sample data.*

## For the best Jarvis

1. **Claude Code as his brain.** You need any paid Claude subscription (the free plan doesn't include Claude Code). Pick it the first
   time you open Jarvis and he installs it for you and opens the sign-in.
2. **ElevenLabs for his voice.** The best voices, with proper laughs, sighs and whispers. Add your own API key and voice ID in
   **Settings > Voice**.

Neither is required. Without them he runs on a [free AI model on your own PC](#no-claude-no-problem) and a built-in offline voice.

## New in 3.28

- **He learns your voice.** Does he mishear you? Open **Settings > Voice > Learn your voice** (or say "calibrate my voice") and read 17 short
  lines out loud. It takes about a minute, and the recordings never leave your PC. You can also teach him a name or word he keeps getting wrong
  (inside a sentence that needs 12 GB of memory or more).
- **Better at app names for everyone.** "Close Discord and open Steam" and "pair my Nanoleaf" are heard right far more often, in every accent tried.
  Needs 12 GB of memory or more.

Not tested yet: a real person reading the lines. It was measured with computer voices in different accents.

## New in 3.27

- **Call him what you like.** Don't want to call him Jarvis? Pick another name in **Settings > Behaviour > His name**, or say "I'll call
  you Friday". He answers to it, and it shows on the PC and your phone. Works with Claude or a local model.

Not tested yet: a real voice saying a new name. Pick one you don't say much, or he'll think you mean him.

## New in 3.26

- **He shows you things.** Ask for a preview and the picture lands in the chat, on the PC and your phone: a picture, a website he built,
  any web page, or your own screen. Tap it to make it bigger. Works with Claude or a local model.

Not tested yet: "show me my screen" on a real PC, and a real phone. Videos and documents still open on the PC.

## New in 3.25

- **Priority speaker.** Games, music and everything else go right down while he talks, and while you talk to him so
  he hears you over the music. Then they come back up. A little, a lot or off, in **Settings > Voice > Priority speaker**.

Not tested yet: audio mixers like the GoXLR, and talking over real speakers. Music louder than your voice still beats him.

## New in 3.24

- **Better ears.** Whole sentences go to a new speech model that copes better with strong accents and noise. It still all happens on
  your PC. It downloads once in the background (516 MB) and uses about 0.8 GB more memory; PCs with under 12 GB keep the old one.
- **Passing remarks aren't orders.** "Next time, yeah" gets a few words back instead of setting him off.

Not tested yet: real people. The accents were computer voices modelled on 13 northern English speakers.

## New in 3.22

- **Barehands tab.** Press **Barehands** at the top, or say "open the board", and move notes, pictures and 3D models around your
  webcam picture with your bare hands. It now looks like the rest of Jarvis, and nobody needs Python for it any more.

Not tested yet: a real hand on a real webcam since the new look. More under [Barehands](#barehands-hand-tracked-board).

## New in 3.21

- **He laughs, sighs and whispers** when it fits. ElevenLabs does it properly, the offline voice does a simpler version, and the
  Professional personality doesn't. Switch it off in **Settings > Voice > Laughs and emotion**.

## New in 3.20

- **Fine on speakers.** Jarvis doesn't answer his own voice, and on Windows 11 he doesn't hear the PC's music, videos or games either.
- **His name can come last in anything you say to him:** "At least I go to work, Jarvis" gets an answer, not only orders and questions.

Not tested yet: real speakers and microphones. Over loud music, or over his own voice, he still misses his name now and then.

## New in 3.19

- **Knows when you're talking to him.** Hands-free ignores you chatting about Jarvis, and "turn it up, Jarvis" now works too.
- **Wake him like in the film.** Clap twice and say "wake up, daddy's home".
- **On your wall.** Experimental: he draws himself around the things on a real wall, through a projector.

More on each under [What he does](#what-he-does). Not tested yet: a real person's voice and claps on a real microphone, the
wake-up song on a real Spotify account, coming in front of a full-screen game, and any real projector or camera.

## New in 3.3: the end of year update

- **A new look.** Floating glass panels around the arc reactor, and one bar at the bottom for music, lights, typing and talking.
- **Hands.** Jarvis can use the apps on your PC: open, close and switch windows, press buttons and links by name, type,
  save, scroll and press keys. It's on by default. Turn it off in **Settings > Behaviour > Computer control**.
- **Instant commands.** Simple requests like "volume 40", "pause" or "open Notepad" happen straight away, without waiting
  for the AI. Anything unclear still goes to Claude.
- **He updates himself.** New versions install while you're away from the PC. More [below](#staying-up-to-date).
- **Your choice of memory folder.** It's on your C: drive unless you pick somewhere else in **Settings > General > Memory folder**.

Memories missing after an update? Pick your old folder in **Settings > General > Memory folder**.

Computer control was tested on a Windows PC with one screen. Not tested yet: clicking across two screens with different
scaling, acting the moment you pause while speaking, and the new look on a 4K screen or with a phone keyboard open.

## What he does

- **HUD:** animated arc reactor projected over a glowing floor, with tilted glass panels for chat, live CPU/RAM/disk
  readings and memory, and a dock for media, lights and talking to Jarvis.
- **Talk to him:** type, push-to-talk (MIC or Ctrl+Shift+Space), or hands-free ("Jarvis, turn it up" or "turn it up, Jarvis").
  Hands-free ignores you talking about him to somebody else. When he isn't sure he stays quiet; "Hey Jarvis" always gets him.
  Replies stream in and are spoken sentence by sentence (ElevenLabs, or a local offline voice).
  He laughs, sighs and whispers when it fits: properly with ElevenLabs, simpler with the offline voice (**Settings > Voice > Laughs and emotion**).
- **Speakers are fine:** he takes his own voice out of the microphone, so he doesn't answer himself. On Windows 11 music, videos and games
  playing on the same PC are taken out too.
- **Wake him like in the film:** with hands-free on, clap twice and say "wake up, daddy's home" (or just "wake up", "I'm home"...).
  "Wake up, Jarvis" works without the claps. He comes to the front of everything, powers up, says hello and plays a song:
  from your own Spotify, or a music file you pick in **Settings > Voice > Wake-up song**. "Stop the music" stops it.
- **Have a proper chat:** say "let's have a chat" or click **Conversation**, and just talk. No button, no "Jarvis" first.
  Talk over him and he shuts up and listens; go quiet or ramble on and he may jump in (**Settings > Behaviour > Let him jump in**).
  Say "that's all" to finish. It also ends after 90 seconds of silence. The microphone is only open while the button says
  **Microphone on**. PC only for now. Works with Claude or a local model (`qwen3:8b`
  or bigger; tiny ones such as `llama3.2:3b` lose the thread and press buttons nobody asked for); with Claude and ElevenLabs it uses more of your
  plan and credit than typing does.
- **Camera mode:** say "camera on" (or click **Camera**) and show him things: "what's this?", "read this label", "does this look
  right?". Uses your webcam, or your phone's own camera on the phone page. He takes one picture when you ask about something,
  not a constant feed. With a local model they stay on your PC, and he needs one that can see pictures (such as `qwen2.5vl:7b` in Ollama); if yours
  can't, he says so instead of guessing. With Claude, those pictures go to Claude like any image you attach. It switches off when you say "camera off", hide
  Jarvis, or leave it five minutes.
- **Shows you things:** ask for a preview and the picture lands in the chat, on the PC and on your phone: a picture, a photo of a website he built
  for you, any web page, or your own screen ("show me my screen", handy from the phone). Tap it to make it bigger. Works on every brain. Not videos or
  documents yet: he opens those on the PC. The last 100 are kept on your PC.
- **On your wall:** plug in a projector, point a webcam at the same wall and say "get on the wall". He flashes stripes for about
  15 seconds, works out where your shelves, frames and TV are, and draws himself in the space between them. Then "where's my
  guitar on the wall?" lights it up. Say "scan the wall" if anything moves, "get off the wall" to stop. The measuring is done on
  your PC with no AI; the camera is only on while he looks. To name things he takes one numbered picture (it goes to Claude if
  Claude is his brain), or you just tell him ("number 2 is the clock"). Best on a plain, light wall with the lights down. New, and so far only tested on simulated walls.
- **Use your apps:** "open Notepad and type hello", "click Save", "switch to Spotify", "scroll down". He finds buttons by
  their names, and won't touch the Windows Security window.
- **Control your PC:** media, volume, any app in your Start menu or Steam library, websites, windows, clipboard,
  sleep/shutdown (he asks first), lock.
- **Music and streaming:** Spotify playback (songs, artists, playlists), Twitch (live status, ads,
  title/category), OBS Studio (scenes, recording, replay buffer, mute a source, start/stop the stream after he checks
  with you), Discord (mute/deafen/leave via your keybinds, server jumps), Elgato Key Light, Nanoleaf
  (press Pair in Settings or say "pair my Nanoleaf", then hold the panels' power button until it flashes).
- **Your own name for him:** don't want to call him Jarvis? Type another name in **Settings > Behaviour > His name**, or say "I'll call you Friday". He answers to it and shows it, on every brain. The app itself is still called Jarvis.
- **Personalities:** Classic, Unfiltered (swears and says it how it is), Professional, Deadpan, Hype man, or describe your own, plus what he calls you. **Settings > Behaviour > Personality**, or just say "be professional" or "call me Dave". Works on every brain.
- **Speaks up first:** a rundown when you sit down for the day, a warning ten minutes before calendar events, and jobs that are stuck on you. Quiet during full-screen games and streams; turn it down or off in Settings, or just tell him.
- **Buzzes your phone:** reminders and anything that needs you, when you're away from the PC or in a game. Free, no extra app: open the phone page, then Settings > Behaviour > Buzz this phone.
- **Learns your routines:** tell him "when I say bedtime, turn the lights off and pause the music", and from then on "bedtime" does it. Any words, any steps; change it or tell him to forget it whenever you like.
- **Remembers your chats:** ask "what did we say about the mugs last week?" and he finds it, exact words not needed. He also saves the lasting bits after a chat without being told. All kept on your PC.
- **Email:** "anything important in my email?", "what did the printer shop want?", "write them a reply". Gmail, iCloud, Yahoo and most others, with an app password in Settings. He leaves drafts for you to send; he can't send.
- **Everyday stuff:** weather, world time, dictionary, maps, reminders (repeating, countdowns, cancel by voice),
  your iCloud calendar ("what's on today?", "add ... on Friday at 7"), notes, a daily briefing,
  screen awareness ("what's on my screen?"), Steam game launching, memory of what matters to you.
- **Works on his own:** "look after my business, check on it every weekday morning" and he plans it, keeps going on a
  schedule, keeps notes and reports back. You choose what each job may do without you; by default that's only research
  and drafts. Click **Jobs** in the top bar to see everything he did, or to pause him. With Claude it uses your plan, so he
  stops at 6 runs a day unless you say otherwise, and he waits while you're in a full-screen game.
- **Pick his brain:** Claude, or a free AI model on your own PC with no account at all. See [No Claude?](#no-claude-no-problem)
- **Builds his own tools:** ask for something he can't do and he says so, then asks "would you like me to build that into me?" Say yes and
  he writes the tool, tries it for real, does the job you asked for and can do it from then on. If it needs a password or key, a box
  opens for you to paste it in, so it never goes through the chat. Works with Claude or a local model (for building, use a 9b model or bigger; smaller ones can use his tools but struggle to write them).
  "What tools have you built?" lists them, "remove the ... tool" drops one. App updates leave them alone.
- **Works on himself:** ask him to fix or add something and he edits his own code, checks it and tells you what changed.
- **Updates himself:** new versions install on their own while you're away from the PC, or say "update yourself".

### No Claude? No problem

The first time you open Jarvis he asks what to think with, Claude or a free model on your PC, and installs neither until you pick.
For the free one press **Set it up for me** and he installs
[Ollama](https://ollama.com) (a free app that runs AI models), downloads a model that suits your PC, and you're talking.
No account, no key, no monthly cost.

On a local model he can still use your apps, music, lights, reminders, calendar, camera and screen, search the web, read and
write files, run commands, build things for you, remember you and work on ongoing jobs. What's different:

| | Claude | Local model |
|---|---|---|
| Everyday requests | Very good | Good with qwen3.5:4b or bigger, with the odd miss |
| Long or fiddly jobs, coding, building websites | Very good | Hit and miss. Keep requests small and check the result |
| Speed | Same on any PC | Depends on your graphics card. Without one, expect 15 to 60 seconds for a short answer and minutes for a web page |
| Web search | Built in | Uses DuckDuckGo, Bing or Wikipedia, which sometimes turn programs away |
| Cost | Paid Claude plan | Free |

What he downloads for you:

| Your PC | Model | Download |
|---|---|---|
| Graphics card with 24 GB | qwen3.5:27b | 17 GB |
| Graphics card with 10 to 23 GB | qwen3.5:9b | 6.6 GB |
| Graphics card with 6 to 9 GB, or 16 GB of RAM and no graphics card | qwen3.5:4b | 3.4 GB |
| Anything smaller | qwen3.5:2b (often gets things wrong) | 2.7 GB |

Tried on 24 December 2026 with 16 everyday requests (reminders, weather, email, news, a small website, the screen) on a
PC with no graphics card: qwen3.5:9b got 14 to 16 right, qwen3.5:4b 16 and qwen3.5:2b about 11. The 27b model hasn't been tried.

Because small models are easier to fool, Jarvis holds them to rules in code as well as in words: no touching antivirus, no
wiping drives or your user folder, no commands or clicks in the same go as reading a web page, and shutting down needs your yes.
While he's on a local model it shares your graphics card, and it lets go 10 minutes after you last talked to him.

Already run your own models? **Settings > Brain > Local model** lists everything in Ollama, LM Studio, llama.cpp, Jan, KoboldCpp or any
OpenAI-compatible server (address ending in `/v1`) and says which can do things and which can only chat. In those other apps, set
the context length to 12288 or more. With Claude set up, the local model is his backup for when Claude stops answering.

### Pick a theme

The default blue, or **Vice City**: change it in **Settings > General > Theme**.

![The Vice City theme: the same layout in pink and teal over a sunset](docs/images/vice-city.jpg)

### On your phone

The same Jarvis, from anywhere, over your own private [Tailscale](https://tailscale.com) network. With Tailscale on both
devices, open `http://<your PC's Tailscale address>:8792` on the phone. Talking to him from the phone needs a secure
address: run `tailscale serve --bg 8792` on the PC and open the link it gives you.

There's no password beyond Tailscale itself, so **anyone on your Tailscale network can control Jarvis, and through him your
PC**. Your home Wi-Fi and the internet can't reach it. Never forward this port on your router.

<p align="center">
  <img src="docs/images/phone.jpg" width="300" alt="Jarvis on a phone, blue theme">
  &nbsp;&nbsp;
  <img src="docs/images/phone-vice.jpg" width="300" alt="Jarvis on a phone, Vice City theme">
</p>

### Looking for clips?

Jarvis doesn't make clips any more. MarkyADHD's separate app **[LocalClip](https://github.com/MarkyADHD/LocalClip)** does: free AI
clipping for Twitch VODs on your own PC.

## What you'll need

- Windows 10/11, a microphone and speakers
- A brain, one of these:
  - **Free:** nothing to get ready. Jarvis sets up a local AI model for you. A graphics card with 6 GB or more is best
  - **Claude:** your own Claude account on any paid plan (the $20/mo Pro plan is enough). If you pick it, Jarvis installs [Claude Code](https://claude.com/claude-code) for you with winget and opens the sign-in
- Optional: Spotify, Twitch, ElevenLabs, Discord, Elgato Key Light, Nanoleaf, OBS Studio 28+ (turn on Tools > WebSocket Server
  Settings > Enable WebSocket server), an iCloud calendar (Settings, with an app-specific password)

## Getting it

**Easiest:** grab the latest `Jarvis Setup <version>.exe` from the [Releases](../../releases) page. The
installer shows the disclaimer below before setup begins.

**From source** (needs Node.js):

```
git clone https://github.com/MarkyADHD/jarvis.git
cd jarvis
npm install
npm start
```

The offline voice (`voices/`, `piper_runtime/`) isn't in git to keep the repo small; take it from a Release
build, or just use ElevenLabs. `npm test` runs the unit tests; `npm run dist` builds the Windows installer.

## Setting him up

Connect Spotify, Twitch, ElevenLabs, your lights, your calendar and Discord keybinds from **Settings** (the sliders icon,
top right). Your keys and settings live in `%APPDATA%\jarvis`, outside the app folder, and the keys are encrypted with Windows
DPAPI. Memory is a folder of plain text notes you can read yourself, in `C:\Users\<you>\JarvisMemory` unless you change it.

![The Settings window](docs/images/settings.jpg)

## Staying up to date

- **Installed copy:** Jarvis checks for a new release every 10 minutes, and checks each download against the fingerprint
  GitHub publishes before installing it. Versions before 3.3 can't do this, so install 3.3 by hand once.
- **Running from source:** he follows every push to `main` once its tests pass, and never overwrites files you've changed.
- He only restarts when you've been off the mouse and keyboard for 2 minutes and he isn't busy.
- Say "update yourself" or right-click the tray icon > **Update now** to skip the wait. Untick **Update automatically**
  there to turn it off.
- If you installed him for all users of the PC, he tells you about updates but you install them yourself.

## Barehands (hand-tracked board)

Press **Barehands** at the top of Jarvis's window, or say "open the board": your webcam fills the window and you move glass cards, notes, pictures and 3D models around with your bare hands. Jarvis's reactor floats on it and shows when he is listening, thinking or talking, and he can put things on the board for you. It works with any brain, Claude or local. The camera is only on while the tab is open. Needs a webcam, and the internet to load the hand tracker.

Inspired by **[barehands](https://github.com/jaredrhod/barehands)** by **Jared Rhodenizer** (@jaredrhod), used with his OK. Thanks, Jared.

## Support me

It costs a lot of money to keep running Jarvis and updating him, and Claude is expensive. If you'd like to support the project,
you can do it here:

**[❤️ streamelements.com/markyadhd/tip](https://streamelements.com/markyadhd/tip)**

Entirely optional, always appreciated, never required.

## Credits & Help

Created by **MarkyADHD**. Tested by **TreeLoc**, right alongside him -- a huge amount of what works today
only works because of that.

Need help, found a bug, or just want to hang out with other people running Jarvis?
**[discord.gg/marky](https://discord.gg/marky)**

Jarvis's memory system was built drawing on ideas from Jared Rhodenizer's own open-source AI-assistant stack
([github.com/jaredrhod](https://github.com/jaredrhod)) -- credit where it's due.

## License

MIT -- see **LICENSE.txt**. Free to use, modify, and share. Third-party components (voice models, npm
packages) carry their own separate licenses.

## Disclaimer

Jarvis has real, broad access to your machine -- it can control your PC (apps, browser, media, windows,
power), click and type inside your apps, run commands, change files, modify its own source code when you ask it
to, and install its own updates. He's told to ask before shutting down or restarting, but he can run other commands without asking
first, and a misheard or misunderstood request is always possible. You're responsible for what you ask him to do. It's provided **AS IS**, with no warranty of any kind (see LICENSE.txt) -- this is free,
hobbyist software, not a commercial product with support guarantees. The creator isn't liable for damages,
data loss, or unintended actions arising from installing or using it. Back up anything important first, the
same as you would with any software that touches your files, and only install it if you're comfortable
running an AI assistant with real control over your own computer. The installer shows this same notice
before setup begins.

**JarvisTrader specifically** (from the older Python Jarvis; not part of v3) was BETA, experimental,
real-money software. It traded on Trading 212 using API keys you supplied yourself, with your own capital,
entirely at your own risk. The creator is not liable for any financial loss arising from installing,
configuring, or using it. Only connect a real account if you understand and accept that risk, and never
with money you can't afford to lose.
