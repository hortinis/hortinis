# ADR-0028: Application deployment

- Status: Accepted
- Date: 2026-12-31

## Context

The gardener needs Hortinis on their own devices, offline and with data that survives updates. A
service worker needs HTTPS with a certificate that the devices trust. Browser data belongs to one
address, so the address must last. There is no backup before Garden walk milestone 10.

The plant catalog is not cleared for distribution. Importing it by hand from a folder is slow on a
phone.

## Decision

### Server

- A container on the owner's own server serves the app, on the local network only. The sync service
  of [ADR-0026](0026-device-synchronization.md) can later run in the same container.
- The address is a subdomain that resolves to the server's local address. Nothing is exposed to the
  internet.
- nginx serves the files and lego renews the certificate, both from Debian stable, so the system's
  normal updates cover them.
- The certificate is publicly trusted and obtained with the DNS challenge, which needs no access from
  the internet. It is a wildcard certificate, so the subdomain does not appear in public certificate
  logs. The DNS key stays in a root-only file on the server and is limited to one DNS zone.
- nginx keeps no access log and logs only critical errors, because page addresses contain garden IDs.

### Publishing

- `scripts/publish.sh` publishes from the owner's computer over SSH, by command.
- `app` publishes only a clean commit that passed `pnpm validate`, and sends the very build that was
  tested. A version is named after the date and short hash of its commit.
- A version is sent to a folder that is not served, then a link switches to it in one step. A run that
  fails or is interrupted leaves the live version alone.
- The server keeps the last five versions of the app, and always the one that was live just before a
  publish: after a rollback it can be older than those five.
- `rollback` writes the current time in the `timestamp` of the earlier version's `ngsw.json`, then
  switches the link back. Angular's service worker ignores a manifest whose hash it remembers, so an
  open app would otherwise miss the return to a version it already had. With the new time, devices
  receive the earlier version as they receive a new one.

### Catalog

- The catalog is served beside the app, under `/catalog/`, and has its own publish command. This
  replaces importing the release from files on each device.
- Every device gets the release with the smaller photos.
- The script checks every file against its SHA-256 before sending, and the app checks them again.
- The catalog stays out of the repository and of the app build. If the address ever opens to the
  internet, the catalog must come off first.
- The server keeps the live catalog and the one before. App rollback never touches the catalog.

### First release

This deployment is the first release: from go-live on, garden data survives every update.

- A schema change adds a Dexie version with its upgrade. The versions already released are frozen.
- It only adds to the data: it does not remove, rename or change the meaning of what is stored.
- The changed data must still open in the previous version of the app, so that a rollback works. Dexie
  opens a database that is newer than the version the app declares.

It is not a commercial release. It clears no catalog content and changes no review or rights status.

## Alternatives considered

- **Caddy** renews certificates itself, but needs a custom build for the DNS provider, which the owner
  would have to update by hand.
- **A container image with a registry** adds a registry and an image build to serve static files.
- **Publishing from GitHub** needs a way into the local network, or a runner on it, and keys outside
  the owner's computer.
- **The catalog inside the app build** would distribute it with every copy of the app, and download it
  again with every update.
- **A self-signed certificate or a private authority** must be installed on every device.

## Consequences

- Away from the local network, devices use the app offline and receive no updates.
- The address should not change. Moving to another needs the export of milestone 10.
- The owner maintains one more container and must notice a failed renewal.
- Schema changes that cannot be made by adding need a new decision.
- A catalog that needs a newer app must be published after that app. After a rollback, the earlier app
  may refuse to download it, but keeps the catalog it already has.
