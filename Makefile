# R36 Games OS. See docs/BUILD.md.
#   make image DEVICE=r36s      one console's card in dist/
#   make images                 every console in devices/
#   make check                  private details, and scripts that name missing files
#   make test                   the player's tests and the card's tests
DEVICE ?= r36s
DEVICES := $(patsubst devices/%/device.json,%,$(wildcard devices/*/device.json))
.PHONY: image images devices check test
image:
	bash build/card-from-source.sh $(DEVICE)
images:
	set -e; for d in $(DEVICES); do bash build/card-from-source.sh $$d; done
devices:
	@echo $(DEVICES)
check:
	node tools/check-clean.mjs
	node tools/check-refs.mjs
test:
	bash build/rt-suite.sh "$(CURDIR)" "$(CURDIR)/work/tests"
	bash tools/os-tests.sh
