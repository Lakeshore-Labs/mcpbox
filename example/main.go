// Run with pnpm demo from the repository root.
package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"strings"

	"github.com/Lakeshore-Labs/mcpbox"
	"github.com/Lakeshore-Labs/mcpbox/sandbox"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type reading struct {
	Words int `json:"words"`
	Pace  int `json:"pace"`
}

func estimate(_ context.Context, _ *mcp.CallToolRequest, in reading) (*mcp.CallToolResult, map[string]int, error) {
	if in.Pace <= 0 || in.Words <= 0 {
		return nil, nil, fmt.Errorf("words and pace must be positive")
	}
	return nil, map[string]int{"words": in.Words, "pace": in.Pace, "minutes": 1 + (in.Words-1)/in.Pace}, nil
}

// The app consists of two tools and one self-contained HTML resource.
func app(view string) *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{Name: "reading-time", Version: "1"}, nil)
	const uri = "ui://reading/estimate.html"
	read := &mcp.ToolAnnotations{ReadOnlyHint: true}
	mcp.AddTool(server, &mcp.Tool{Name: "estimate", Title: "Reading time", Annotations: read, Meta: mcp.Meta{"ui": map[string]any{"resourceUri": uri}}}, estimate)
	mcp.AddTool(server, &mcp.Tool{Name: "recalculate", Annotations: read, Meta: mcp.Meta{"ui": map[string]any{"visibility": []string{"app"}}}}, estimate)
	server.AddResource(&mcp.Resource{URI: uri, Name: "Reading time", MIMEType: mcpbox.ResourceMIMEType},
		func(context.Context, *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
			return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: uri, Text: view, MIMEType: mcpbox.ResourceMIMEType}}}, nil
		})
	return server
}

func main() {
	script, err := os.ReadFile("example/dist/view.js")
	if err != nil {
		log.Fatal("run pnpm demo from the repository root")
	}
	html := "<!doctype html><meta charset=utf-8><body><script type=module>" + strings.ReplaceAll(string(script), "</script", `<\/script`) + "</script>"
	server := app(html)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	origin := "http://" + listener.Addr().String()
	mux := http.NewServeMux()
	mux.Handle("sandbox.localhost/", sandbox.Handler(origin))
	mux.Handle("127.0.0.1/mcp", mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true}))
	mux.HandleFunc("127.0.0.1/host.js", func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, "example/dist/host.js") })
	mux.HandleFunc("127.0.0.1/{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", fmt.Sprintf("default-src 'self'; style-src 'self' 'unsafe-inline'; frame-src http://sandbox.localhost:%d; frame-ancestors 'none'", listener.Addr().(*net.TCPAddr).Port))
		fmt.Fprint(w, `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1">
<title>MCPbox · Reading time</title>
<style>body{font:16px system-ui;color:#142f38;background:#f2f6f6;margin:0}main{margin:12vh auto;width:min(92%,620px)}h1{letter-spacing:-.04em;font-size:32px;margin:10px 0}small{font-weight:650;letter-spacing:.06em;color:#166856}p{line-height:1.6}iframe{display:block;width:100%;height:220px;border:0;background:white;border-radius:16px;box-shadow:0 2px 10px #163d3910;margin:24px 0}</style>
<main><small>MCPbox · Host</small><h1>Reading time</h1><p>The host called <code>estimate</code> for a 3,000-word article. Choose a pace in the app to ask the server for a new estimate.</p><div id="view">Opening the app…</div></main><script type=module src=/host.js></script></html>`)
	})
	fmt.Println(origin)
	log.Fatal(http.Serve(listener, mux))
}
