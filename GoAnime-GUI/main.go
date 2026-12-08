package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"os"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	gui "github.com/yourusername/GoAnime-GUI/gui/app"
)

//go:embed all:gui/app/frontend/my-app/dist
var embeddedAssets embed.FS

func main() {
	assets, err := fs.Sub(embeddedAssets, "gui/app/frontend/my-app/dist")
	if err != nil {
		log.Fatal(err)
	}

	app := gui.NewApp()

	err = wails.Run(&options.App{
		Title:  "GoAnime-GUI",
		Width:  1024,
		Height: 768,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		OnStartup: gui.StartupHandler(app),
		Bind: []interface{}{
			app,
		},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Erro ao iniciar o Wails: %v\n", err)
		os.Exit(1)
	}
}
