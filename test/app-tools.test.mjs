import assert from "node:assert/strict"
import test from "node:test"
import { InMemoryTransport } from "@modelcontextprotocol/client"
import { App } from "@modelcontextprotocol/ext-apps"
import { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge"
import { watchAppTools } from "../src/index.ts"

const tool = (name) => ({ name, inputSchema: { type: "object" }, _meta: { source: "view" } })

async function connect(t, list) {
  const app = new App({ name: "board", version: "1" }, { tools: { listChanged: true } }, { autoResize: false })
  const bridge = new AppBridge(null, { name: "host", version: "1" }, {})
  app.onlisttools = list
  app.oncalltool = async ({ name }) => ({ content: [{ type: "text", text: name }] })
  const [host, view] = InMemoryTransport.createLinkedPair()
  await bridge.connect(host)
  t.after(() => bridge.close())
  return { app, bridge, open: () => app.connect(view) }
}

test("an initialized view offers every page of tools to the host for direct SDK calls", async (t) => {
  const { bridge, open } = await connect(t, async ({ cursor }) =>
    cursor === "next" ? { tools: [tool("move")] } : { tools: [tool("read")], nextCursor: "next" },
  )
  const listed = Promise.withResolvers()
  const stop = watchAppTools(bridge, (tools, signal) => listed.resolve({ tools, signal }), () => {})
  await open()
  const { tools, signal } = await listed.promise
  assert.deepEqual(tools, [tool("read"), tool("move")])
  const result = await bridge.callTool({ name: tools[1].name, arguments: {} }, { signal })
  assert.equal(result.content[0].text, "move")
  stop()
  assert.equal(signal.aborted, true)
})

test("a list change supersedes an unfinished listing on an already open bridge", async (t) => {
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  let calls = 0
  const { app, bridge, open } = await connect(t, async () => {
    if (++calls > 1) return { tools: [tool("current")] }
    started.resolve()
    return pending.promise
  })
  await open()
  const refreshed = Promise.withResolvers()
  const seen = []
  const stop = watchAppTools(bridge, (tools) => {
    seen.push(tools)
    refreshed.resolve()
  }, () => {})
  await started.promise
  await app.sendToolListChanged()
  await refreshed.promise
  pending.resolve({ tools: [tool("stale")] })
  await new Promise(setImmediate)
  assert.deepEqual(seen, [[tool("current")]])
  stop()
})

test("closing the bridge drops its tools once and preserves the host's close handler", async (t) => {
  const { bridge, open } = await connect(t, async () => ({ tools: [tool("read")] }))
  const listed = Promise.withResolvers()
  let closed = 0, dropped = 0
  const previous = () => closed++
  bridge.onclose = previous
  const stop = watchAppTools(bridge, (_, signal) => listed.resolve(signal), () => dropped++)
  await open()
  const signal = await listed.promise
  await bridge.close()
  stop()
  assert.equal(signal.aborted, true)
  assert.equal(closed, 1)
  assert.equal(dropped, 1)
  assert.equal(bridge.onclose, previous)
})

test("a failed page never publishes a partial tool list", async (t) => {
  const { bridge, open } = await connect(t, async ({ cursor }) => {
    if (cursor) throw new Error("unavailable")
    return { tools: [tool("partial")], nextCursor: "next" }
  })
  const listed = Promise.withResolvers()
  const stop = watchAppTools(bridge, listed.resolve, () => {})
  await open()
  assert.deepEqual(await listed.promise, [])
  stop()
})
