import { createRoot } from "react-dom/client"
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"
import { appCapabilities, visibleTo } from "@lakeshore-labs/mcpbox"
import { McpApp } from "@lakeshore-labs/mcpbox/react"

const endpoint = new URL("/mcp", location.href)
const sandbox = new URL("/sandbox.html", location.href)
sandbox.hostname = "sandbox.localhost"

const client = new Client(
  { name: "demo-host", version: "1" },
  {
    capabilities: appCapabilities,
  },
)
await client.connect(new StreamableHTTPClientTransport(endpoint))
const tool = (await client.listTools()).tools.find((t) => t.name === "estimate" && visibleTo(t, "model"))
if (!tool) throw new Error("Missing estimate tool")
const input = { words: 3000, pace: 200 }
const result = await client.callTool({ name: tool.name, arguments: input })
await client.close()

createRoot(document.getElementById("view")!).render(
  <McpApp endpoint={endpoint.href} sandbox={sandbox.href} tool={tool} input={input} result={result} />,
)
