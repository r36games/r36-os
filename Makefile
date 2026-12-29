# R36 Games OS. See docs/BUILD.md.
#   make image DEVICE=r36s UPDATES=off     one console's card in dist/, with automatic updates off. Without that word they are on, and ours would replace a system you changed
#   make images                 every console in devices/ whose card is made here (the Raspberry Pi 4's is put together on a Pi: devices/rpi4/build-card.sh)
#   make check                  private details, and scripts that name missing files
#   make test                   the player's tests and the card's tests, about two and a half hours. In parts: make test PART=1/8
#   make test-player, test-card one of the two, in parts too
DEVICE ?= r36s
DEVICES := $(patsubst devices/%/device.json,%,$(wildcard devices/*/device.json))
.PHONY: image images devices check test test-player test-card
export PART
image:
	bash build/card-from-source.sh $(DEVICE)
images:
	set -e; for d in $(DEVICES); do if [ -f devices/$$d/build-card.sh ]; then echo "$$d: put together on the board itself, devices/$$d/build-card.sh"; else bash build/card-from-source.sh $$d; fi; done
devices:
	@echo $(DEVICES)
check:
	node tools/check-clean.mjs
	node tools/check-refs.mjs
test:
	r=0; $(MAKE) test-player || r=1; $(MAKE) test-card || r=1; exit $$r
test-player:
	bash build/rt-suite.sh "$(CURDIR)" "$(CURDIR)/work/tests"
test-card:
	bash tools/os-tests.sh
