# Lube Code (lcode) - 100% VS Code clone written from scratch in Lube + pure C99 plugin
LUBE_DIR ?= /Volumes/1tb_External/dev/lube
LUBE     := $(LUBE_DIR)/lube
CC       ?= cc
CFLAGS   ?= -O2 -std=c99 -Wall -Wextra -Wno-unused-parameter

APP_BUNDLE := /Applications/Lube Code.app
LSREGISTER := /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

UNAME := $(shell uname -s 2>/dev/null)
ifeq ($(UNAME),Darwin)
  CFLAGS       += -fblocks
  PLUGIN_EXT   := .dylib
  PLUGIN_FLAGS := -dynamiclib -Wl,-undefined,dynamic_lookup
  OS_LIBS      := -framework AppKit -framework WebKit -framework Foundation
else
  PLUGIN_EXT   := .so
  PLUGIN_FLAGS := -shared -fPIC
  OS_LIBS      := -lutil -lpthread
endif

.PHONY: all plugin sync-plugins build app install uninstall hot clean

all: plugin sync-plugins build

plugins:
	mkdir -p plugins

sync-plugins: | plugins
	@for p in $(LUBE_DIR)/plugins/*$(PLUGIN_EXT); do \
		if [ -f "$$p" ]; then cp -f "$$p" plugins/; fi; \
	done

plugin: plugins/lcode_os$(PLUGIN_EXT)

plugins/lcode_os$(PLUGIN_EXT): src/c/lcode_os.c | plugins
	$(CC) $(CFLAGS) $(PLUGIN_FLAGS) -I$(LUBE_DIR)/src -o $@ $< $(OS_LIBS)

build: plugin sync-plugins
	LUBE_PLUGINS="$(CURDIR)/plugins:$(LUBE_DIR)/plugins" LUBE_SRC="$(LUBE_DIR)/src" $(LUBE) --build src/main.lube -o lcode

app: build
ifeq ($(UNAME),Darwin)
	mkdir -p "$(APP_BUNDLE)/Contents/MacOS/plugins"
	mkdir -p "$(APP_BUNDLE)/Contents/Resources/app/bin"
	cp -f lcode "$(APP_BUNDLE)/Contents/MacOS/LubeCode"
	chmod +x "$(APP_BUNDLE)/Contents/MacOS/LubeCode"
	cp -f plugins/*$(PLUGIN_EXT) "$(APP_BUNDLE)/Contents/MacOS/plugins/"
	cp -f resources/LubeCode.icns "$(APP_BUNDLE)/Contents/Resources/LubeCode.icns"
	rsync -a --delete ui "$(APP_BUNDLE)/Contents/Resources/app/"
	rsync -a --delete ext_host "$(APP_BUNDLE)/Contents/Resources/app/"
	rsync -a --delete resources "$(APP_BUNDLE)/Contents/Resources/app/"
	@printf '%s\n' \
		'#!/bin/sh' \
		'set -e' \
		'APP_RES="/Applications/Lube Code.app/Contents/Resources/app"' \
		'APP_BIN="/Applications/Lube Code.app/Contents/MacOS/LubeCode"' \
		'if [ -z "$$LCODE_HOME_APP" ]; then' \
		'  if [ -f "/Volumes/1tb_External/dev/lube-code/ui/workbench.js" ]; then' \
		'    export LCODE_HOME_APP="/Volumes/1tb_External/dev/lube-code"' \
		'  else' \
		'    export LCODE_HOME_APP="$$APP_RES"' \
		'  fi' \
		'fi' \
		'SYNC=0' \
		'for arg in "$$@"; do' \
		'  case "$$arg" in' \
		'    -v|--version|-h|--help|--status|--list-extensions|--show-versions|--install-extension|--uninstall-extension|-w|--wait|-|--dev|--hot|--web)' \
		'      SYNC=1 ;;' \
		'  esac' \
		'done' \
		'if [ "$$SYNC" = "1" ]; then' \
		'  exec "$$APP_BIN" "$$@"' \
		'fi' \
		'nohup "$$APP_BIN" "$$@" </dev/null >/dev/null 2>&1 &' \
		'exit 0' \
		> "$(APP_BUNDLE)/Contents/Resources/app/bin/lcode"
	chmod +x "$(APP_BUNDLE)/Contents/Resources/app/bin/lcode"
	@printf '%s\n' \
		'<?xml version="1.0" encoding="UTF-8"?>' \
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">' \
		'<plist version="1.0">' \
		'<dict>' \
		'  <key>CFBundleDevelopmentRegion</key><string>en</string>' \
		'  <key>CFBundleDisplayName</key><string>Lube Code</string>' \
		'  <key>CFBundleName</key><string>Lube Code</string>' \
		'  <key>CFBundleExecutable</key><string>LubeCode</string>' \
		'  <key>CFBundleIconFile</key><string>LubeCode</string>' \
		'  <key>CFBundleIdentifier</key><string>dev.lube.code</string>' \
		'  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>' \
		'  <key>CFBundlePackageType</key><string>APPL</string>' \
		'  <key>CFBundleShortVersionString</key><string>1.96.0</string>' \
		'  <key>CFBundleVersion</key><string>1.96.0</string>' \
		'  <key>LSMinimumSystemVersion</key><string>12.0</string>' \
		'  <key>NSHighResolutionCapable</key><true/>' \
		'  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>' \
		'  <key>CFBundleDocumentTypes</key>' \
		'  <array>' \
		'    <dict>' \
		'      <key>CFBundleTypeExtensions</key><array><string>lube</string></array>' \
		'      <key>CFBundleTypeIconFile</key><string>LubeCode</string>' \
		'      <key>CFBundleTypeName</key><string>Lube Source File</string>' \
		'      <key>CFBundleTypeRole</key><string>Editor</string>' \
		'      <key>LSHandlerRank</key><string>Owner</string>' \
		'    </dict>' \
		'    <dict>' \
		'      <key>CFBundleTypeName</key><string>Folder</string>' \
		'      <key>CFBundleTypeRole</key><string>Editor</string>' \
		'      <key>LSHandlerRank</key><string>Alternate</string>' \
		'      <key>LSItemContentTypes</key>' \
		'      <array>' \
		'        <string>public.folder</string>' \
		'        <string>public.directory</string>' \
		'      </array>' \
		'    </dict>' \
		'    <dict>' \
		'      <key>CFBundleTypeName</key><string>Source Code &amp; Text Document</string>' \
		'      <key>CFBundleTypeRole</key><string>Editor</string>' \
		'      <key>LSHandlerRank</key><string>Alternate</string>' \
		'      <key>LSItemContentTypes</key>' \
		'      <array>' \
		'        <string>public.source-code</string>' \
		'        <string>public.plain-text</string>' \
		'        <string>public.json</string>' \
		'        <string>public.data</string>' \
		'      </array>' \
		'    </dict>' \
		'  </array>' \
		'</dict>' \
		'</plist>' \
		> "$(APP_BUNDLE)/Contents/Info.plist"
	touch "$(APP_BUNDLE)"
	@if [ -x "$(LSREGISTER)" ]; then "$(LSREGISTER)" -f "$(APP_BUNDLE)" >/dev/null 2>&1 || true; fi
endif

install: build app
	@mkdir -p "$(HOME)/.local/bin"
	ln -sf "$(APP_BUNDLE)/Contents/Resources/app/bin/lcode" "$(HOME)/.local/bin/lcode"
	@if [ -d "/opt/homebrew/bin" ] && [ -w "/opt/homebrew/bin" ]; then \
		ln -sf "$(APP_BUNDLE)/Contents/Resources/app/bin/lcode" "/opt/homebrew/bin/lcode"; \
		echo "Installed lcode -> /opt/homebrew/bin/lcode"; \
	fi
	@echo "Installed lcode -> $(HOME)/.local/bin/lcode"
	@echo "Installed macOS app -> $(APP_BUNDLE)"

uninstall:
	rm -f "/opt/homebrew/bin/lcode" "$(HOME)/.local/bin/lcode"
	rm -rf "$(APP_BUNDLE)"

hot: plugin sync-plugins
	LUBE_PLUGINS="$(CURDIR)/plugins:$(LUBE_DIR)/plugins" $(LUBE) --hot src/main.lube --dev

clean:
	rm -rf plugins/lcode_os$(PLUGIN_EXT) lcode
