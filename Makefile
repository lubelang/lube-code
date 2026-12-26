# Lube Code (lcode) - 100% VS Code clone written from scratch in Lube + pure C99 plugin
LUBE_DIR ?= /Volumes/1tb_External/dev/lube
LUBE     := $(LUBE_DIR)/lube
CC       ?= cc
CFLAGS   ?= -O2 -std=c99 -Wall -Wextra -Wno-unused-parameter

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

.PHONY: all plugin sync-plugins build hot test clean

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

hot: plugin sync-plugins
	LUBE_PLUGINS="$(CURDIR)/plugins:$(LUBE_DIR)/plugins" $(LUBE) --hot src/main.lube --dev

clean:
	rm -rf plugins/lcode_os$(PLUGIN_EXT) lcode
