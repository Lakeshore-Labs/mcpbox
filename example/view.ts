import { App } from "@modelcontextprotocol/ext-apps"

const app = new App({ name: "reader", version: "1" }, {})
document.body.innerHTML = `
<style>
body {font:16px system-ui; color:#142f38;margin:0;padding:26px}
small {font-weight:650;letter-spacing:.06em;color:#166856}
output {display:block;font-size:40px;letter-spacing:-.045em;font-weight:650;margin:8px 0 18px}
fieldset {border:0;margin:0;padding:0;display:flex;gap:8px;flex-wrap:wrap}
button {cursor:pointer;font:inherit;border:1px solid #d0dedc;border-radius:8px;background:white;color:inherit;padding:9px 14px}
button[aria-pressed=true] {color:white;background:#166856;border-color:#166856}
</style>
<small>MCP App · Words per minute</small><output aria-live="polite">Calculating…</output>
<fieldset aria-label="Reading pace"><button>150</button><button>200</button><button>250</button><button>300</button></fieldset>`
const output = document.querySelector("output")!
let words = 0
function display(data: unknown) {
  if (
    !data ||
    typeof data !== "object" ||
    !("words" in data) ||
    !("minutes" in data) ||
    !("pace" in data) ||
    typeof data.words !== "number" ||
    typeof data.minutes !== "number"
  )
    throw new Error("Invalid estimate")
  words = data.words
  output.textContent = data.minutes + " minutes"
  for (const button of document.querySelectorAll("button"))
    button.setAttribute("aria-pressed", String(button.textContent === String(data.pace)))
}
app.addEventListener("toolresult", (result) => display(result.structuredContent))
const controls = document.querySelector("fieldset")!
controls.onclick = async (event) => {
  if (!(event.target instanceof HTMLButtonElement) || !words) return
  controls.disabled = true
  try {
    const result = await app.callServerTool({
      name: "recalculate",
      arguments: { words, pace: Number(event.target.textContent) },
    })
    display(result.structuredContent)
  } catch {
    output.textContent = "Unable to recalculate"
  } finally {
    controls.disabled = false
  }
}
await app.connect()
