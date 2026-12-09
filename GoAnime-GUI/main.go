package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"os"

	gui "github.com/lui662/GoAnime-GUI/gui/app"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
)

//go:embed all:gui/app/frontend/my-app/dist
var embeddedAssets embed.FS

//go:embed docs/assets/logo-dark.png
var appIcon []byte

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
		Linux: &linux.Options{
			Icon: appIcon,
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
