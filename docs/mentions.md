# Connecting a local agent

This fork highlights a leading `@Codex` or `@Claude` in a new comment or reply. The picker accepts Tab, Enter or a click. Escape dismisses it. Handles are case insensitive. Mentions in the middle of prose and in code examples stay ordinary text.

The plugin emits one local workspace event after a successful save. Editing, loading and syncing existing comments never dispatch a request. The [event type](../src/mentions.ts) contains a sidecar key, a comment ID, the chosen agent, a review flag and a callback. Text, note paths and credentials stay out of the event. Mobile needs no desktop dependencies.

## Adapter contract

Install a trusted companion in the vault where delivery is wanted. A desktop companion can subscribe in its own plugin's `onload` method.

```js
this.registerEvent(
    this.app.workspace.on("margin-comments:mention", (event) => {
        const { noteKey, commentId, agent, review } = event;
        event.handle(() => this.replyToComment(noteKey, commentId, agent, review));
    }),
);
```

The example shows the interface. Supply your own `replyToComment` implementation. The fork ships without a provider, shell command or background service. Only the first listener to claim the event synchronously gets to run its callback. Start provider work inside the callback so a second adapter cannot duplicate a request.

1. Validate the vault, sidecar key, comment ID and allowed agents. Read the [sidecar](agent-contract.md) and check that the author, leading mention, scope and open thread agree with the request. An author name alone does not authenticate a user.
2. Send only the question and the root's selected text. Include the note only when the question is exactly `review` or starts with `review:` and the flag agrees. Treat note contents as untrusted data. Keep credentials outside the vault.
3. Before writing, verify that the request still matches, the thread is open and there is no previous reply to this request. Append one attributed reply under the root. Preserve the Markdown and other comments.
4. Resolve the promise with `posted` after saving, or `paused`, `cancelled` or `failed`. With no listener the result is `offline`. The plugin reports the result in Obsidian. When the desktop window is unfocused and notification permission is granted it also requests a system notification, with the agent name and no note or comment text.

A local CLI request runs in the session chosen by the adapter. Mentioning an agent does not identify a particular open chat.
