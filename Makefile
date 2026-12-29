# Lube Code (lcode) - 100% VS Code clone written from scratch in Lube + pure C99 plugin
VERSION  ?= 0.1.1
LUBE_DIR ?= /Volumes/1tb_External/dev/lube
LUBE      = $(LUBE_DIR)/lube$(EXE)
CC       ?= cc
CFLAGS   ?= -O2 -std=c99 -Wall -Wextra -Wno-unused-parameter

APP_BUNDLE ?= /Applications/Lube Code.app
LSREGISTER := /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
REQ_PLUGINS := fs net sys lcode_os

UNAME := $(shell uname -s 2>/dev/null)
ARCH  := $(shell uname -m 2>/dev/null)
EXE   :=
ifeq ($(UNAME),Darwin)
  CFLAGS       += -fblocks
  PLUGIN_EXT   := .dylib
  PLUGIN_FLAGS := -dynamiclib -Wl,-undefined,dynamic_lookup
  OS_LIBS      := -framework AppKit -framework WebKit -framework Foundation
else ifneq (,$(filter MINGW% MSYS% CYGWIN%,$(UNAME)))
  EXE          := .exe
  PLUGIN_EXT   := .dll
  PLUGIN_FLAGS := -shared -static-libgcc
  OS_LIBS      :=
else
  PLUGIN_EXT   := .so
  PLUGIN_FLAGS := -shared -fPIC
  OS_LIBS      := -lutil -lpthread -lm
endif

.PHONY: all plugin sync-plugins build app install uninstall hot clean

all: build

plugins:
	mkdir -p plugins

sync-plugins: | plugins
	@for f in plugins/*$(PLUGIN_EXT); do \
		[ -e "$$f" ] || continue; \
		case "$$f" in */lcode_os$(PLUGIN_EXT)) ;; *) rm -f "$$f" ;; esac; \
	done
	@for name in fs net sys; do \
		if [ -f "$(LUBE_DIR)/plugins/$${name}$(PLUGIN_EXT)" ]; then \
			cp -f "$(LUBE_DIR)/plugins/$${name}$(PLUGIN_EXT)" plugins/; \
		fi; \
	done

plugin: plugins/lcode_os$(PLUGIN_EXT)

plugins/lcode_os$(PLUGIN_EXT): src/c/lcode_os.c | plugins
	$(CC) $(CFLAGS) $(PLUGIN_FLAGS) -I$(LUBE_DIR)/src -o $@ $< $(OS_LIBS)

build: sync-plugins plugin
	rm -rf .build_plugins && mkdir -p .build_plugins
	cp -f plugins/*$(PLUGIN_EXT) .build_plugins/
	rm -f plugins/lcode_os$(PLUGIN_EXT)
	LUBE_PLUGINS=".build_plugins" LUBE_SRC="$(LUBE_DIR)/src" $(LUBE) --build --small src/main.lube -o lcode$(EXE)
	cp -f .build_plugins/lcode_os$(PLUGIN_EXT) plugins/
	rm -rf .build_plugins
	chmod +x lcode$(EXE)

app: build
ifeq ($(UNAME),Darwin)
	rm -rf "$(APP_BUNDLE)/Contents/MacOS/plugins" "$(APP_BUNDLE)/Contents/lib/lube/plugins" "$(APP_BUNDLE)/Contents/_CodeSignature"
	mkdir -p "$(APP_BUNDLE)/Contents/MacOS"
	mkdir -p "$(APP_BUNDLE)/Contents/lib/lube/plugins"
	mkdir -p "$(APP_BUNDLE)/Contents/Resources/app/bin"
	cp -f lcode "$(APP_BUNDLE)/Contents/MacOS/LubeCode"
	chmod +x "$(APP_BUNDLE)/Contents/MacOS/LubeCode"
	@for name in $(REQ_PLUGINS); do \
		cp -f "plugins/$${name}$(PLUGIN_EXT)" "$(APP_BUNDLE)/Contents/lib/lube/plugins/"; \
	done
	cp -f resources/LubeCode.icns "$(APP_BUNDLE)/Contents/Resources/LubeCode.icns"
	rsync -a --delete ui "$(APP_BUNDLE)/Contents/Resources/app/"
	rsync -a --delete ext_host "$(APP_BUNDLE)/Contents/Resources/app/"
	rsync -a --delete --exclude='*.icns' resources "$(APP_BUNDLE)/Contents/Resources/app/"
	ln -sf ../../LubeCode.icns "$(APP_BUNDLE)/Contents/Resources/app/resources/LubeCode.icns"
	@printf '%s\n' \
		'#!/bin/sh' \
		'set -e' \
		'SELF="$$0"' \
		'if [ -L "$$SELF" ]; then SELF="$$(readlink "$$SELF")"; fi' \
		'BIN_DIR="$$(CDPATH= cd -- "$$(dirname -- "$$SELF")" && pwd)"' \
		'APP_RES="$$(CDPATH= cd -- "$$BIN_DIR/.." && pwd)"' \
		'APP_BIN="$$(CDPATH= cd -- "$$APP_RES/../../MacOS" && pwd)/LubeCode"' \
		'if [ -z "$$LCODE_HOME_APP" ]; then' \
		'  export LCODE_HOME_APP="$$APP_RES"' \
		'fi' \
		'SYNC=0' \
		'for arg in "$$@"; do' \
		'  case "$$arg" in' \
		'    -v|--version|-h|--help|-s|--status|--list-extensions|--show-versions|--install-extension|--uninstall-extension|-w|--wait|-|--dev|--hot|--web)' \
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
		'  <key>CFBundleShortVersionString</key><string>$(VERSION)</string>' \
		'  <key>CFBundleVersion</key><string>$(VERSION)</string>' \
		'  <key>LSMinimumSystemVersion</key><string>12.0</string>' \
		'  <key>NSHighResolutionCapable</key><true/>' \
		'  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>' \
		'  <key>NSRemovableVolumesUsageDescription</key><string>Lube Code accesses source code workspaces stored on external and removable volumes.</string>' \
		'  <key>NSNetworkVolumesUsageDescription</key><string>Lube Code accesses source code workspaces stored on network volumes.</string>' \
		'  <key>NSDesktopFolderUsageDescription</key><string>Lube Code accesses files and project folders on your Desktop.</string>' \
		'  <key>NSDocumentsFolderUsageDescription</key><string>Lube Code accesses files and project folders in your Documents folder.</string>' \
		'  <key>NSDownloadsFolderUsageDescription</key><string>Lube Code accesses files and project folders in your Downloads folder.</string>' \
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
	@codesign --force --sign - "$(APP_BUNDLE)/Contents/lib/lube/plugins/"*$(PLUGIN_EXT)
	@codesign --force --deep --sign - --identifier dev.lube.code "$(APP_BUNDLE)"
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
