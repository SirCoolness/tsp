package tsp

import "embed"

// Viewer holds the editable static browser shipped with tsp.
//
//go:embed site
var Viewer embed.FS
