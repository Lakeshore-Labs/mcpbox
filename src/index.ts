import type { Client } from "@modelcontextprotocol/client"
import {
  type AppBridge,
  type McpUiResourceCsp,
  type McpUiResourcePermissions,
  type McpUiSandboxProxyReadyNotification,
  PostMessageTransport,
  RESOURCE_MIME_TYPE,
  buildAllowAttribute,
} from "@modelcontextprotocol/ext-apps/app-bridge"

export { getToolUiResourceUri, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/app-bridge"

export const appCapabilities = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } },
}

export type Tool = Awaited<ReturnType<Client["listTools"]>>["tools"][number]
export type AppResource = {
  html: string
  meta?: { csp?: McpUiResourceCsp; permissions?: McpUiResourcePermissions; prefersBorder?: boolean } | null
}

export function visibleTo(tool: Pick<Tool, "_meta">, audience: "app" | "model") {
  const visibility = (tool._meta?.ui as { visibility?: unknown } | undefined)?.visibility
  return visibility === undefined || (Array.isArray(visibility) && visibility.includes(audience))
}

/** Resource contents take precedence over the declaration. Never use HTML
 * belonging to another URI, including a sibling in a multi-part response. */
export async function readApp(client: Client, uri: string): Promise<AppResource | undefined> {
  if (!uri.startsWith("ui://")) return
  const content = (await client.readResource({ uri })).contents.findLast((c) => c.uri === uri)
  if (!content) return
  let { mimeType } = content
  let meta = content._meta?.ui
  if ((meta === undefined || !mimeType) && client.listResources) {
    let cursor: string | undefined
    do {
      const page = await client.listResources(cursor ? { cursor } : undefined).catch(() => undefined)
      const listed = page?.resources.find((r) => r.uri === uri)
      if (listed) {
        meta ??= listed._meta?.ui
        mimeType ??= listed.mimeType
        break
      }
      cursor = page?.nextCursor
    } while (cursor)
  }
  if (mimeType !== RESOURCE_MIME_TYPE) return
  const html =
    "text" in content
      ? content.text
      : new TextDecoder().decode(Uint8Array.from(atob(content.blob), (ch) => ch.charCodeAt(0)))
  if (html.trim()) return { html, meta: meta as AppResource["meta"] }
}

// AppBridge sets up forwarding in connect(). Check the current list, including
// later pages, before handing a request to the SDK's own forwarding function.
function restrictCalls(bridge: AppBridge, client: Client) {
  const forward = bridge.oncalltool
  if (!forward) return
  bridge.oncalltool = undefined
  bridge.oncalltool = async (params, extra) => {
    let cursor: string | undefined
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined, { signal: extra.mcpReq.signal })
      const tool = page.tools.find((t) => t.name === params.name)
      if (tool) {
        if (visibleTo(tool, "app")) return forward(params, extra)
        break
      }
      cursor = page.nextCursor
    } while (cursor)
    throw new Error("Not a tool this app may call: " + params.name)
  }
}

const READY: McpUiSandboxProxyReadyNotification["method"] = "ui/notifications/sandbox-proxy-ready"

/** A frame's WindowProxy survives navigation. Check its origin on every
 * message and restrict outgoing messages to the same sandbox origin. */
export function connectFrame(
  frame: HTMLIFrameElement,
  bridge: AppBridge,
  options: {
    sandbox: string | URL
    client?: Client | null
    resource: AppResource
    onConnected?: () => void
    onError: (error: Error) => void
  },
) {
  const url = new URL(options.sandbox, location.href)
  if (!["http:", "https:"].includes(url.protocol) || url.origin === location.origin)
    throw new Error("The MCP Apps sandbox must use a separate HTTP(S) origin.")
  const { csp, permissions } = options.resource.meta ?? {}
  if (csp) url.searchParams.set("csp", JSON.stringify(csp))
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms")
  frame.referrerPolicy = "origin"
  frame.allow = [buildAllowAttribute(permissions), "focus-without-user-activation 'none'"]
    .filter(Boolean)
    .join("; ")
  let closed = false,
    asked = false
  const timer = window.setTimeout(() => fail(new Error("MCP Apps sandbox did not become ready")), 30_000)
  function dispose() {
    closed = true
    window.clearTimeout(timer)
    window.removeEventListener("message", receive, true)
  }
  function fail(error: Error) {
    if (closed) return
    dispose()
    void bridge.close()
    options.onError(error)
  }
  function receive(e: MessageEvent) {
    const source = frame.contentWindow
    if (!source || e.source !== source) return
    if (e.origin !== url.origin) {
      e.stopImmediatePropagation()
      fail(new Error("MCP Apps sandbox changed origin"))
      return
    }
    if (asked || e.data?.method !== READY) return
    asked = true
    const target = { postMessage: (message: unknown) => source.postMessage(message, url.origin) } as Window
    void bridge
      .connect(new PostMessageTransport(target, source))
      .then(() => {
        if (closed) return
        if (options.client) restrictCalls(bridge, options.client)
        options.onConnected?.()
        return bridge.sendSandboxResourceReady({ html: options.resource.html, csp, permissions })
      })
      .then(() => window.clearTimeout(timer))
      .catch(fail)
  }
  window.addEventListener("message", receive, true)
  frame.src = url.href
  return dispose
}

// VS Code's ChatMcpAppModel also bounds how many pages a view can supply.
const MAX_PAGES = 100

/** Watch tools offered by one view. Pass the view's signal to bridge.callTool.
 * The host owns the bridge and must stop watching when it removes the view. */
export function watchAppTools(
  bridge: AppBridge,
  onTools: (tools: Tool[], signal: AbortSignal) => void,
  onClose: () => void,
) {
  let view: AbortController | undefined
  let listing: AbortController | undefined

  async function refresh() {
    if (!view) return
    // A relist supersedes discovery, but must not cancel a call already in progress.
    listing?.abort()
    listing = new AbortController()
    const { signal } = listing
    const tools: Tool[] = []
    try {
      let cursor: string | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await bridge.listTools(cursor === undefined ? {} : { cursor }, { signal })
        if (signal.aborted) return
        tools.push(...result.tools)
        cursor = result.nextCursor
        if (cursor === undefined) break
      }
      if (cursor !== undefined) tools.length = 0
    } catch {
      tools.length = 0 // Never offer a partial list.
    }
    if (!signal.aborted) onTools(tools, view.signal)
  }

  function drop() {
    if (!view) return
    listing?.abort()
    view.abort()
    view = undefined
    onClose()
  }
  function initialized() {
    drop()
    if (!bridge.getAppCapabilities()?.tools) return
    view = new AbortController()
    void refresh()
  }

  // Protocol.onclose is a single slot. Preserve the host's own handler.
  const previous = bridge.onclose
  function closed() {
    stop()
    previous?.()
  }
  let stopped = false
  function stop() {
    if (stopped) return
    stopped = true
    bridge.removeEventListener("initialized", initialized)
    bridge.removeNotificationHandler("notifications/tools/list_changed")
    if (bridge.onclose === closed) bridge.onclose = previous
    drop()
  }
  bridge.setNotificationHandler("notifications/tools/list_changed", refresh)
  bridge.addEventListener("initialized", initialized)
  bridge.onclose = closed
  initialized()
  return stop
}
