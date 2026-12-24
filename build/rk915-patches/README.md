# The changes to the RK915 Wi-Fi driver on every R36 Ultra card

The driver is `rk915-e2fd6165....tar.gz` with these six patches, in this order. All are under the driver's own licence, GPL-2.0.

| Patch | Author | Origin |
|---|---|---|
| 0001 rk915-abort-recovery-on-bringup-fail | Adri (zenmode-adri) | github.com/zenmode-adri/Zenith, commit 9eb9feac487b782257049c11ebabd2b39ed279e7, 6 Oct 2026 |
| 0002 rk915-diag-reset-wait | Adri (zenmode-adri) | the same commit |
| 0003 rk915-down_fw_in_probe-solo-en-R36-Ultra | Adri (zenmode-adri) | commit 35a9f09881cfba8341875176f7d62e25a7487615, 7 Oct 2026 |
| 0004 rk915-no-null-deref-in-pending-operates | Adri (zenmode-adri) | commit 491be5576d06f737bdb3e1239421d940fdbfdb0b, 7 Oct 2026 |
| 0005 rk915-ultra-firmware-irq-proc | R36 Games | 16 Dec 2026 |
| 0006 rk915-set-key-software-ciphers | R36 Games | 17 Dec 2026 |

Built this way against the card's kernel, the driver's machine code is the same as the one on the cards (checked 20 Dec 2026).
