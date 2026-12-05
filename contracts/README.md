# Contracts boundary

The web application must never compile or invent contract artifacts in a user
session. Contract source, generated artifacts, proving keys, and their exact
Midnight toolchain versions are versioned and deployed as a separate release.

MVP contracts required before wallet mode is enabled:

1. `studio-token`: creator-controlled unshielded token mint plus transfer.
2. `claim-campaign`: fixed-reward vault, claim window, max claim count,
   creator-only withdrawal, and one claim per identity.

`src/lib/midnight-adapter.ts` is the sole browser-facing integration point.
Its wallet implementation must use artifacts built with a version compatible
with the target network. Until those artifacts are audited and deployed, the
application deliberately stays in `demo` mode.
