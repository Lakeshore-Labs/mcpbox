package mcpbox

import (
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"testing"
)

func TestResourceURI(t *testing.T) {
	const uri = "ui://reader/card"
	for _, tc := range []struct {
		meta mcp.Meta
		want string
	}{
		{nil, ""},
		{mcp.Meta{"ui/resourceUri": uri}, uri},
		{mcp.Meta{"ui": map[string]any{"resourceUri": uri}, "ui/resourceUri": "ui://other"}, uri},
		{mcp.Meta{"ui": map[string]any{"resourceUri": "https://example.com"}}, ""},
	} {
		if got := ResourceURI(&mcp.Tool{Meta: tc.meta}); got != tc.want {
			t.Errorf("got %q, want %q", got, tc.want)
		}
	}
}

func TestVisibility(t *testing.T) {
	for _, tc := range []struct {
		ui         map[string]any
		app, model bool
	}{
		{nil, true, true},
		{map[string]any{"visibility": []any{"model"}}, false, true},
		{map[string]any{"visibility": []string{"app"}}, true, false},
		{map[string]any{"visibility": []any{"app", "model"}}, true, true},
		{map[string]any{"visibility": "app"}, false, false},
	} {
		tool := &mcp.Tool{Meta: mcp.Meta{"ui": tc.ui}}
		if VisibleTo(tool, "app") != tc.app || VisibleTo(tool, "model") != tc.model {
			t.Errorf("incorrect visibility for %v", tc.ui)
		}
	}
}
