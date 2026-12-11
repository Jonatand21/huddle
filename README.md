# Huddle + Jenny Music Bot + Jenny AI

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

The default model is `gemini-3.1-flash-lite`. You can override it by setting `GEMINI_MODEL` on the server. The API key is only used by the server and is never sent to the browser. The AI receives a short excerpt of recent messages in the same channel as context. Requests have basic per-user and server-wide rate limits.

Google's free tier has usage limits and may use submitted content to improve Google products. Check [Gemini API pricing and free-tier details](https://ai.google.dev/gemini-api/docs/pricing) before using it with private conversations.

## Other server settings

- `PORT` (defaults to `3000`)
- `ADMIN_PASSWORD` (recommended; otherwise a temporary password is printed at startup)
- `SESSION_SECRET` (recommended for persistent sessions across restarts)
- `DATABASE_URL` (optional PostgreSQL connection string)
