# Huddle

Huddle is a small group chat with text channels, voice, pictures, GIFs, polls, message replies, pins and search, a music bot, and two chat bots (Jenny AI and Luke Belmer) with matching custom pixel-art avatars.

## Join

Open **[huddle-b8bt.onrender.com](https://huddle-b8bt.onrender.com/)** and send that link to anyone you want in the room. Everyone lands in the same server.

1. Choose **Guest**, type a name, and press **Join as guest**. You can chat right away.
2. Or choose **Create account** (3–20 letters, numbers, or underscores, password at least 8 characters) so your name, picture, and settings follow you to other devices. **Sign in** uses that account later.

Text channels are **#general**, **#random**, and **#dev**. Voice channels are **Lounge** and **Study hall**. Click a voice channel to join the call. The first tap on a phone also starts sound and call audio.

The site sleeps when nobody has used it for a while. The first visit after that can take up to a minute while it wakes up; wait on the page and it will load.

A few things that help once you are in:

- Headphones if you are in a voice channel, so Jenny's voice does not loop back into someone's mic.
- Chrome, Edge, or Safari if you want Jenny to listen in a call (the robot button). Firefox can still chat and use voice.
- In chat, `@AI` or `!ai` asks Jenny. `@Luke`, `!luke`, or `/luke` asks Luke. Type `/` to see commands, `/help` lists them.
- In a voice channel, `!play` plus a YouTube link (or ask Jenny to play a song) starts music for everyone there.

## Run locally

1. Install Node.js 18 or newer.
2. In this folder, run `npm install`.
3. Set the environment variable `GEMINI_API_KEY` (see below).
4. Run `npm start` and open `http://localhost:3000`.

## Enable the AI chatbot (free Gemini API tier)

1. Create an API key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Set it as a **server environment variable** named `GEMINI_API_KEY`.
   - Windows PowerShell, for the current terminal session:
     ```powershell
     $env:GEMINI_API_KEY="paste-your-key-here"
     npm start
     ```
   - Render: open your service's **Environment** settings, add `GEMINI_API_KEY`, save, and redeploy/restart.
3. In chat, mention `@AI` followed by a question, or use `!ai` followed by a question. Jenny AI can also search YouTube and queue a song when you ask directly to play it. Join a voice channel first, then try `@AI play Daft Punk One More Time` or `!ai spela ABBA Dancing Queen`. The search uses the free `yt-search` package and plays the selected result through the existing YouTube embedded player; no additional API key is required.

Examples:

```text
@AI Explain how WebRTC works in simple terms.
!ai Vad är skillnaden mellan TCP och UDP?
@AI play Daft Punk One More Time
!ai spela ABBA Dancing Queen
```

Jenny AI also understands what is shared in the channel (only when you address her, she never replies on her own):

- **Pictures:** send a picture with `@AI what is this?` as the caption, or write `@AI ...` within the next few messages. She looks at the newest recent picture.
- **GIFs:** she can't see the animation, only its title, so she reacts to that (`@AI what do you think of that GIF?`).
- **Polls:** she sees each poll's question, options and current votes (`@AI which option is winning?`), and can create one: `@AI make a poll about where to eat: pizza, sushi, tacos`. You get the "Close poll" button for polls she makes for you.

The default model is `gemini-3.1-flash-lite`. You can override it by setting `GEMINI_MODEL` on the server. The API key is only used by the server and is never sent to the browser. The AI receives a short excerpt of recent messages in the same channel as context. Requests have basic per-user and server-wide rate limits.

Google's free tier has usage limits and may use submitted content to improve Google products. Check [Gemini API pricing and free-tier details](https://ai.google.dev/gemini-api/docs/pricing) before using it with private conversations.

## Luke Belmer (character bot)

Luke Belmer is a second bot. He has one thing on his mind: a story about Tristan Tate, a video, Johnnie Walker at duty-free, the war room and "I studied, bro". Whatever you say to him, he finds a link between it and that story, and he answers in one to three short, confident sentences.

- Ask him with `@Luke <anything>`, `!luke <anything>` or `/luke <anything>`. The `@` list suggests him too.
- He stays in character and never calls himself an AI. He does not give medical, legal or financial advice, and he drops the joke if someone may be in danger.
- He uses the same `GEMINI_API_KEY` as Jenny AI, and the same shared request limit. Each person gets one answer every 6 seconds.
- **A tag always gets an answer**, as long as the 6-second rule and the shared limit allow it.
- **He also joins in on his own now and then:** about once per 20 messages in a channel. Set `LUKE_EVERY` on the server to change that number (for example `LUKE_EVERY=5`), or `LUKE_EVERY=0` to stop the random replies. Each answer, tagged or not, starts the count again.
- He never reads his own messages, so he cannot answer himself and cannot start a loop with Jenny AI.

## Deploy on Render with persistent accounts

**Important:** Render web-service filesystems are ephemeral by default. Accounts stored in `data/accounts.json` can disappear after a restart or redeploy. For persistent accounts, connect PostgreSQL:

1. Create a PostgreSQL database in Render (or use a PostgreSQL provider such as Neon).
2. Copy its connection string. If the database is a Render database in the same region, use its **Internal Database URL** where available.
3. Open the Huddle web service in Render and go to **Environment** (not the Shell tab).
4. Add `DATABASE_URL` with the PostgreSQL connection string as its value.
5. Add `SESSION_SECRET` with a long random secret. Generate one locally with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
6. Add `ADMIN_PASSWORD` with a strong private admin password.
7. Save changes and redeploy. The server creates the `accounts` table automatically.

When running on Render without `DATABASE_URL`, account registration is disabled rather than saving accounts to temporary storage. Guest access still works. Existing accounts that were only stored in Render's temporary `data/accounts.json` cannot be recovered after that file has been lost; users will need to register again once PostgreSQL is connected.

## Pictures, GIFs, reactions, polls and commands

- **Pictures:** click the picture button, paste from the clipboard, or drag a file into the chat. Add an optional caption, then press Enter. PNG, JPEG, GIF and WebP up to 6 MB (large photos are shrunk in the browser first). The chat shows a small preview and a "Sending…" note until the server answers; click the picture to see it full size. Messages, replies, pins, reactions, polls and pictures are saved (see below).
- **GIFs:** click **GIF** or type `/gif cats`. Needs `GIPHY_API_KEY` or `KLIPY_API_KEY` on the server (`GIF_RATING` optional, default `pg-13`).
- **Reactions:** hover a message and click the smiley, then click a reaction chip to add or remove yours.
- **Replies:** use a message's reply button to add a quoted preview to your next message. Click a quote to jump back to its original while it is in recent history.
- **Pins:** use the pin button on a message, then click the pin icon at the top right of the chat (or type `/pins`) to find pinned messages. Pins stay available even when they fall outside the newest 100 messages.
- **Search:** click the search icon at the top right of the chat, or type `/search <text>`, to find text in that channel's recent messages and pinned messages.
- **Delete:** authors can delete their own messages; owners and admins can delete any.
- **Soundboard:** in a voice channel, type `/sound airhorn`. Type `/sound` to see every sound. Sounds: airhorn, rimshot, trombone, tada, boing, ding, drumroll, womp.
- **Profile picture:** type `/settings` in chat (or right-click your own name) and choose a picture under **Profile picture**. Your browser crops it to a square and shrinks it to 256 pixels, then it shows next to your name in chat, in the Online list and in voice channels. Use **Remove** to go back to your letter avatar. Guests keep their picture until they leave.
- **Links** in messages are clickable.
- **Typing:** other people in the channel see "Ada is typing…" under the messages. When you ask Jenny AI something, everyone in the channel sees "Jenny is thinking…" until the answer arrives.

Slash commands (type `/` to see suggestions, `/help` lists them): `/search`, `/pins`, `/settings`, `/invite`, `/me`, `/shrug`, `/tableflip`, `/unflip`, `/flip`, `/roll 2d6`, `/poll "Question" "A" "B"`, `/gif`, `/sound`, and for owners and admins `/kick name` and `/ban name`.

## Music and video

In a voice channel, `!play <YouTube link>` (or asking Jenny AI to play something) starts a song for everyone in the channel at the same time. When the track is a YouTube video, a small player appears at the bottom right of the page with the track title. In the expanded voice room the video moves into the share area, like a shared screen. Jenny's avatar gets the green speaking ring while a song plays or she talks. Use the **Video** button in the voice panel to hide or show it, for example to save bandwidth on a phone. The button only appears while a YouTube video is the current track.

## Voice controls from anywhere

While you are in a voice channel, the voice controls are commands, so you can use them from any text channel:

- `/join <voice channel>` and `/leave`
- `/mute` and `/unmute`
- `/jenny` (or `/jenny on`, `/jenny off`) lets Jenny listen to your microphone, the same as the robot button
- `/screen` starts or stops sharing your screen, and `/room` opens the voice room
- `/video` shows or hides the music video
- `/activity` opens Activities, `/activity wordle` or `/activity tictactoe` starts a game and `/activity stop` ends it

The voice panel under the channel list has five buttons: **Share screen**, **Activities**, **Soundboard**, **Full screen** (opens the voice room, press it again or Escape to return) and **Leave voice**. **Video** and **View screen** appear there when a song plays or someone shares a screen. Empty the chat bar to see the channel buttons at the top right: search and pinned messages.

## Jenny in voice calls

In a voice channel, type `/jenny` to let Jenny listen to **your** microphone. Then say, for example, "Jenny, what is the capital of Australia?", "Jenny, play Daft Punk One More Time" or "Jenny, skip". She answers out loud (everyone in the channel hears it) and posts the answer in #general. Saying only "Jenny" makes her wait for your question for a few seconds.

- Opt-in per person: only people who turned it on are transcribed, everyone in the channel is notified, and a robot icon shows next to them. Muting your microphone also stops it.
- Speech recognition runs in your browser (Web Speech API, works in Chrome, Edge and Safari, not Firefox). In Chrome the audio is processed by Google. The server only receives text, keeps the last few minutes in memory for context, and never saves it.
- Replies use the same `GEMINI_API_KEY` and rate limits as `@AI`. The recognition language is chosen in Settings.
- Use headphones if you can: speakers can make other people's microphones pick up Jenny's voice.

## Activities

While you are in a voice channel, type `/activity` to start a shared game for everyone in the call. It opens for the whole channel at once, and people who join later get the game that is already running.

- **Wordle:** the whole call shares one board and six tries. Anyone can type a word (keyboard or the on-screen keys) and press Enter; each guess shows who made it. Green means the right letter in the right place, yellow means it is in the word elsewhere, grey means it is not in the word. The secret word stays on the server until the game ends, and guesses must be real five-letter words. **Play again** starts a new word, and **End** closes the activity for everyone.
- **Tic-Tac-Toe:** the person who starts is X; another person in the call claims O by making their first move. Everyone else can watch. Turns and wins are checked on the server, and **Play again** starts a fresh board. The game ends if either player leaves the call.
- Press **Close** (or Escape) to hide the window without ending the game; the Activities button turns green while a game is running and hidden. Leaving the voice channel closes it for you, and it ends when the last person leaves.
- The word lists are in `wordle-words.js` (about 2,300 answers and 13,000 accepted guesses).

## Themes

The button at the top of the channel list opens the theme list. Pick **Midnight**, **Forest**, **Ocean**, **Dusk**, **Ember**, **Lavender** or **Daylight** (light mode). The three small dots show each theme's main colours. The theme is saved on this device only, so each device can use its own. Use the arrow keys and Enter, or Escape to close the list, if you use a keyboard.

## Saved settings

Signed-in accounts keep these on the server (in the `accounts` table), so they follow you to other devices: display name, profile picture, avatar colour, echo and noise options, microphone mute (you join voice muted if you left it muted), music volume, people you muted and their volume, sound effects, and Jenny's recognition language. The first time an account signs in, whatever the device already had is uploaded. Guests keep them on that device only. Theme is always per device. "Let Jenny listen" is never saved.

## Saved messages

When `DATABASE_URL` is set, chat history is saved to PostgreSQL (tables `messages`, `polls`, `images` and `pinned_messages` are created automatically) and restored on startup: the latest 100 unpinned messages per channel, plus all pinned messages, with their reactions, polls, replies and pictures. Deleted messages and unpinned messages older than the latest 100 are removed from the database too, along with their pictures and their small previews, so storage stays bounded (on a 1 GB free database, keep pictures reasonably small). On startup, pictures older than 30 days that no visible message uses are also removed. Without a database, local development saves to `data/chat.json` (pictures are not saved), and on Render chat resets on every restart.

## Phones and tablets

On a narrow screen the channel list and the people list slide in over the chat. Use the two buttons at the top of the chat: the menu button opens the channels, the people button opens the online list and the moderation log. Pick a channel to close the list again, or tap the dark area beside it. The first tap on the page also starts sound, speech and call audio, which iPhone and iPad need.

## Roles

Every user has one of four roles: **Owner**, **Admin**, **User** (default) or **Bot**. Owners and admins show a badge next to their name in the Online list, voice channels and chat, and can kick and ban.

- **Saved bans:** bans are written to the database (or to `data/mod.json` in local development), so a banned person stays out after a restart.
- **Moderation log:** the right-hand panel shows the last kicks, bans and unbans to owners and admins, with the time. It is saved the same way.

- **Becoming Owner:** type `/admin <ADMIN_PASSWORD>` in any chat channel. The message is never posted. Accounts keep the Owner role in the database, so you only need to do this once.
- **Changing roles:** right-click a user and pick a role under **Role**. Owners can give anyone any role. Admins can only switch regular users and bots between User and Bot. Nobody can change their own role.
- Roles on accounts are saved in the `accounts` table (a `role` column is added automatically). Guests keep a role only until they leave.

## Voice

When someone mutes their microphone, a muted-mic icon appears next to them in the voice channel list and the Online list, and next to your own name when you are the one muted. While connected, type `/room` to open a near-fullscreen view of everyone in the call. Mute, leave, or return to chat from the controls; press Escape to return.

- **Profile buttons:** the bottom left row has **Mute**, **Deafen** and **Settings** next to your name. Deafen silences every voice and the music, and it also mutes your microphone; it shows red while it is on and is saved on this device only. Settings opens the settings window (`/settings` does the same).
- **Screen sharing:** click the screen button in the voice panel or type `/screen` while connected, then choose a screen, window or browser tab in your browser's picker. The video appears in the expanded voice room for everyone in the call, and the screens share the room's height when several people share at once. Sharing runs up to 1080p at 30 fps with text sharpness prioritised. Screen audio is not shared. Whoever is sharing gets a red screen icon with a LIVE tag next to their name in the voice channel list, the Online list and the voice room. The voice channel shows a screen icon, the **View screen** button turns red and names who to watch, and you get a short notice when someone starts sharing. Your own screen is not mirrored back to you in the voice room.

## Other server settings

- `PORT` (defaults to `3000`; Render supplies this automatically)
- `ADMIN_PASSWORD` (set this in Render Environment; otherwise a temporary password is printed at startup)
- `SESSION_SECRET` (set a stable random value in Render Environment so logins survive server restarts)
- `GIPHY_API_KEY` or `KLIPY_API_KEY` (enables the GIF picker)
- `DATABASE_URL` (PostgreSQL connection string; required for persistent account registration on Render)
