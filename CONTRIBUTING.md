# Contributing

Fixes, device reports, translations and docs are welcome.

1. Fork the repo and make a branch. One change in each pull request.
2. Run the checks (see [docs/BUILD.md](docs/BUILD.md)): `make check` and `make test`. For a change to the docs alone, `make check` is enough.
3. Commit with `git commit -s`. That adds the [Developer Certificate of Origin](https://developercertificate.org) line.
4. Say what you really tested. "Works on X" means it ran on X. If you have no handheld, write "not tested on a console".

## Rules
- **You keep your copyright.** Your change is shared under the licence of the folder it is in ([LICENSING.md](LICENSING.md)):
  MPL-2.0 for the OS, MIT for `ultra-run/kit/` and the example games, GPL-2.0 for kernel and driver patches.
- **Other people's work** needs its licence, author and address in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **No firmware or binaries** unless their licence clearly lets us pass them on. No games that are not yours.
- **No private details:** no names of family or customers, no addresses, home folders, keys or passwords.
- **Never write to a console's built-in storage,** and never raise a voltage or clock, in a change sent here.
- Plain JavaScript modules, no new dependency without a reason, LF line endings.

Many players are children. Keep issues suitable, and follow the [code of conduct](CODE_OF_CONDUCT.md).
A new console: [docs/SUPPORT-A-DEVICE.md](docs/SUPPORT-A-DEVICE.md).
