# Buzz for iPhone and iPad

[Install Buzz through TestFlight or Xcode](iPhone.org)

- `BuzzKit`: a Swift package with everything that is not a view: the hub's data, the requests, drafts, and texts on their way. It has no packages from outside. It builds and is tested on Linux.
- `App`: the SwiftUI views on top of it.
- `Full`: a second app, for iPhone and iPad, close to the web page. [What it has and how it is split](Full.org).

The phone reaches the hub as Safari does: over the `https://` address that `tailscale serve` gives it. Tailscale says who is asking; the app has no login and no token.

On iPad, Return sends, Shift+Return adds a line and Escape leaves the draft
in the field. **Real hardware keyboard untested.** The tests run with the
simulator’s hardware keyboard turned off, so they do not press real keys.
They exercise the editor handler directly
and use the software keyboard and send arrow for the full conversation.

## Requests

The app uses these and no others. All are the web page's own requests, and the hub has no code for the app.

| Request | For | When |
|---|---|---|
| `GET /waiting?limit=1` | Is this Buzz, and am I let in? | When the owner enters an address |
| `GET /api/usage-summary` | Weekly bars and the selected account’s limits | On opening Usage, every 120 s while visible unless Low data is on, and on pull to refresh |
| `GET /api/state` | Agents, teams, questions, current tasks, the newest 300 messages | Every 2 s while the app is in front, or 10 s with Low data. After a failure 1, 2, 4, 8, 15, then every 30 s |
| `GET /api/chats` | The newest message of each chat | Once each time the app comes to the front |
| `GET /api/agents/NAME/messages?scope=owner&limit=60&before=ID` | A page of a chat | When a chat opens with less than 30 messages, or the owner scrolls up |
| `GET /tasks?compact=true` | All tasks, finished ones without text | When the owner asks for finished tasks |
| `GET /tasks/ID` | One task with all its text | When a task from that list opens |
| `GET /tasks/ID/comments?limit=N` with `before` or `after` | A part of a thread | When a thread opens, when the state shows a newer comment, or for earlier ones |
| `GET /api/peek/NAME` | An agent's screen | Every 2 s while the screen is open. With Low data, on opening and on tap only |
| `POST /owner/send` | A message, or the answer to a question | |
| `POST /tasks/ID/comments` | A comment | |
| `POST /owner/cancel` | Take back a message that may have arrived | |
| `POST /api/messages/ID/cancel` | Cancel a message that the hub holds | |
| `GET /voice` | Can the hub write down speech? | When a message field is on the screen, at most once a minute |
| `POST /voice/transcribe` | A recording, as AAC; the answer is its words | After each dictation, one at a time |
| `POST /waiting/ID/close` | Close a question without an answer | |

`/api/state` sends only what changed: the app names what it has in `If-None-Match` and `X-State-Have`, and mostly gets an empty 304.

## Rules

- **A text is never lost and never sent twice.** It is saved before the first attempt. Each attempt has the same `client_id`, and the hub takes each id once.
- **"Not sent" is only said when the hub said so.** No answer, or one that is not clear, means "not known". Such a text goes out again by itself for an hour; after that the owner decides.
- **Order:** texts to one agent, or to one thread, go one at a time. One that waits for the owner holds back the later ones.
- **An answer** replies to the message that has the question, so that the hub can settle it.
- **Dictation** sends nothing by itself: the words go into the draft. Send during a dictation ends it: the text goes to the outbox at once, waits there for its words, and then goes out by itself. Later texts do not wait for it. Without words nothing goes out, and an answer whose question was closed meanwhile goes back into its draft. The sound is a file from the first moment on, and it is deleted when its words are saved in the draft or the message. It is an AAC stream and not m4a, which cannot be read when the app ends before the file is closed. "Busy" (429) means wait. Other failures are tried again, and the owner can try again or delete.
- **A held message** (the agent is busy or not there) is at the hub, which types it later.
- **Unread** counts on this device only.
- **Fields can come and go.** A model reads each field on its own; only an id or a name must be there.

## Tests

```
ios/BuzzKit/test.sh          # fake server, and a private hub with invented data
swift test                   # in ios/BuzzKit: without the private hub
```

`test.sh` needs Swift 6.2 or newer and `PYTHON`, a Python with this repo's packages. The hub it starts takes a free port, has no terminals, and never touches a hub in use.

## Appearance

Choose a theme in Settings on the Agents tab. The first theme in the dashboard
list is also the iPhone default. After changing the dashboard palette, run
`python3 ios/themes.py` and include the regenerated `WebThemes.swift`.
`tests/test_ios_themes.py` checks that they agree.

The app uses the system monospace face for names, controls and times. Section
titles use Iowan Old Style italic when installed, with the system serif as a
fallback. The system body face gives message previews more room. No fonts ship
with the app. All three use Dynamic Type.

## Markdown

The app reads a message as the web page does. Its parser is `BuzzKit/Sources/BuzzKit/Markdown.swift`.
After a change to the page's Markdown, its tests or its code colours run:

    npm run app-cases         # the texts of the page's tests, with what the page makes of them
    npm run app-code-colors   # highlight.js, packed for the app

`npm test` fails while one of the two is out of date, and the tests in `BuzzKit` fail while the app reads a text in another way.
