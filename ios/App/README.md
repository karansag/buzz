# Buzz for iPhone and iPad

The app targets iOS 26. The SwiftUI views use the local [BuzzKit](../BuzzKit)
package. From this directory on a Mac with Xcode and XcodeGen installed, run

```sh
xcodegen generate
open Buzz.xcodeproj
```

Choose the Buzz scheme and an iPhone or iPad simulator. Make project changes in
`project.yml` and regenerate. Leave the generated project out of Git.

Buzz opens in one window so two copies cannot write to the same drafts.
On iPad, a window at least 720 points wide shows the list and the selected
chat, task or screen together. Narrow the window to show just the detail.
The back button returns to the list. In a message or comment field on a
hardware keyboard, Return sends, Shift-Return adds a line and Escape leaves
the field with the draft intact.

## Try it without a hub

Open the canvas in `Sources/Previews.swift` for light, dark and accessibility
text samples. To open one screen in a Debug build, add two launch arguments,
`-buzz-sample` and one of `connect`, `agents`, `waiting`, `tasks`, `chat`,
`thread` or `screen`. These use fictional field notes in memory and skip
the saved address. The UI test takes one picture of each.

## Connect a phone

Turn on Tailscale. Enter the HTTPS address you use for Buzz in Safari. Use
the gear on Agents to change hubs. Each hub keeps separate drafts and
pending messages. The app shows a warning and the last update time if it
loses the connection.

- **Agents** groups conversations by team. The sort menu also offers recent
  activity across teams. Open a chat and tap the terminal icon for a
  read-only screen. Zoom controls and horizontal scrolling keep
  terminal columns aligned.
- **Waiting** has a separate reply field for each source message. Open chat
  to see the conversation. A message composed there is a separate draft.
- **Tasks** starts with unfinished tasks. Include finished tasks to search
  the archive by title, number or assignee. Comments use the hub's default
  recipient, the assignee.

Outside sample mode, sending is real. If a send is unconfirmed, use **Try
again** on the pending item to reuse its client ID. Typing a new copy
creates another message. The web page is still needed for attachments.
