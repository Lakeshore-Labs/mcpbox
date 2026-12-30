# MCPbox

Build or host an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview)
with the official MCP SDKs. MCPbox shares the browser bridge, sandbox and metadata
handling used by [Desktop](https://github.com/Lakeshore-Labs/desktop) and
[Harness UI](https://github.com/Lakeshore-Labs/harness-ui).

## Try both sides

With Go 1.25+, Node 24+ and pnpm 11, run the local example.

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Open the printed loopback URL. The host calls `estimate` once. The app displays
**15 minutes**. Select **300** words per minute. The view calls the app-only
`recalculate` tool and the server returns **10 minutes**. No API keys are required.

| Role | Example | Responsibility |
| --- | --- | --- |
| MCP host | [host.tsx](example/host.tsx) | Select an authorized server, discover tools, call a tool and display its result |
| App's MCP server | [main.go](example/main.go) | Declare a tool's `_meta.ui.resourceUri`, return the view through `resources/read` and handle calls |
| App's view | [view.ts](example/view.ts) | Use the official `App` to receive the initial result and call the server from the sandbox |

## Build an app

Use the MCP SDK's tool and resource types. Give the tool a `ui://` resource URI
and serve self-contained HTML with MIME type `text/html;profile=mcp-app`.
Declare required resource origins and permissions in the resource's `_meta.ui`.
Use `_meta.ui.visibility: ["app"]` for a tool intended only for the view.
Set up event handlers before `app.connect()`. The example bundles the view with
esbuild. The host can be any compatible MCP Apps client.

## Host an app

Install the TypeScript source from Git and use matching peer versions.
The React entry also takes React 19. Pin the repository to a commit in your app.

```sh
pnpm add "github:Lakeshore-Labs/mcpbox#<commit>" @modelcontextprotocol/client@2.4.0 @modelcontextprotocol/ext-apps@2.0.4
go get "github.com/Lakeshore-Labs/mcpbox@<commit>"
```

Advertise `appCapabilities` in the TypeScript client or use `mcpbox.AppCapabilities()`
in Go. Pass the original tool from `tools/list`, the arguments, and its complete
`tools/call` result to the component.

```tsx
import { McpApp } from "@lakeshore-labs/mcpbox/react"

<McpApp
  endpoint={endpoint}
  sandbox={sandbox}
  tool={tool}
  input={args}
  result={result}
  fallback={<pre>{JSON.stringify(result, null, 2)}</pre>}
/>
```

The component loads the declared view and sends the saved input and result after
initialization. Mounting it never runs the initial tool again. A missing or failed
view uses the fallback. The host's CSS sets the frame width.

Use an authenticated Streamable HTTP endpoint scoped to one upstream server
and account. Authorize every call and resource read. Visibility controls which
tools the client presents. Keep credentials in the host. The view receives tool
input and output, including extension metadata.

Serve [`sandbox.Handler(hostOrigin)`](sandbox/) on a separate origin you control.
Set the host's `frame-src` to that origin. Allow the host origin in the sandbox's
`frame-ancestors` and pass the full sandbox page URL to the component. The bridge
passes the resource's CSP and permissions to the sandbox.

For chat panes and windows, use `readApp(client, uri)` and
`connectFrame(frame, bridge, options)`. Supply the SDK's AppBridge and your own
callbacks and presentation. On close, call the returned cleanup function and
close your bridge. With a client, view calls check app visibility against live
tool pages. With a custom handler, enforce this check in the handler.
Use `visibleTo(tool, "model")` when building the model's tool list. The Go
equivalents for policy code are `mcpbox.VisibleTo` and `mcpbox.ResourceURI`.

## Use tools provided by an open view

An app can offer tools of its own. For example, a board can let the host read
the current position. The host calls the view through the SDK's
[AppBridge](https://github.com/modelcontextprotocol/ext-apps/blob/main/src/app-bridge.ts#L2325-L2347).
The [published spec](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx#L515-L523)
defines the capability. The [draft](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx#app-provided-tools)
describes the lifecycle.

For hosts that own their bridge, `watchAppTools` reports the current list after
initialization and on `notifications/tools/list_changed`. Use the SDK directly
for calls. Keep approval and tool naming in the host.

```ts
import { watchAppTools } from "@lakeshore-labs/mcpbox"

const stop = watchAppTools(bridge, (tools, signal) => {
  showTools(tools, (name, args) =>
    bridge.callTool({ name, arguments: args }, { signal }))
}, clearTools)
```

Here `showTools` and `clearTools` are the host's UI callbacks. Treat the app's
tool descriptions and results as untrusted. The watcher owns the bridge's
single list-change handler. A new listing supersedes the previous listing
without interrupting calls. Following [VS Code's example](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/toolInvocationParts/chatMcpAppModel.ts#L1188-L1224),
discovery is limited to 100 pages. An incomplete list exposes no tools.
On navigation, close or `stop()`, the signal aborts and the host clears the
view's tools. Call `stop()` when removing the view. The host closes the bridge.

## Checks

```sh
pnpm typecheck
pnpm test
go test -run '^Test(ResourceURI|Visibility|CSPHeader|Page|Hosts|WildcardHost)$' . ./sandbox
```

MCPbox code is MIT licensed. See [NOTICE](sandbox/NOTICE) and
[the upstream license](sandbox/LICENSE.ext-apps) for the SDK sandbox.
