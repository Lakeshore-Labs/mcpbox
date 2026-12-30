// Package mcpbox reads MCP Apps metadata on the official Go SDK's types.
package mcpbox

import (
	"slices"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const ResourceMIMEType = "text/html;profile=mcp-app"

// AppCapabilities advertises support for HTML views. Hosts can add other
// capabilities to the returned value before constructing their MCP client.
func AppCapabilities() *mcp.ClientCapabilities {
	caps := &mcp.ClientCapabilities{}
	caps.AddExtension("io.modelcontextprotocol/ui", map[string]any{"mimeTypes": []string{ResourceMIMEType}})
	return caps
}

// ResourceURI returns the tool's declared view, including the legacy key
// supported by the ext-apps SDK.
func ResourceURI(t *mcp.Tool) string {
	if t == nil {
		return ""
	}
	ui, _ := t.Meta["ui"].(map[string]any)
	uri, _ := ui["resourceUri"].(string)
	if uri == "" {
		uri, _ = t.Meta["ui/resourceUri"].(string)
	}
	if strings.HasPrefix(uri, "ui://") && len(uri) > len("ui://") {
		return uri
	}
	return ""
}

// VisibleTo reports whether a tool is visible to "app" or "model".
// Visibility controls presentation. The host still authorizes each call.
func VisibleTo(t *mcp.Tool, audience string) bool {
	if t == nil || audience != "app" && audience != "model" {
		return false
	}
	ui, _ := t.Meta["ui"].(map[string]any)
	value, declared := ui["visibility"]
	if !declared {
		return true
	}
	switch v := value.(type) {
	case []any:
		return slices.Contains(v, any(audience))
	case []string:
		return slices.Contains(v, audience)
	}
	return false
}
