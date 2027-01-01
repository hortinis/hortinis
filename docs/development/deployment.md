# Deployment

How to set up the server that serves Hortinis on the local network, publish to it and go back. The
reasons are in [ADR-0028](../architecture/decisions/0028-app-deployment.md).

`hortinis.example.org`, `example.org` and `192.0.2.10` stand for the real address, domain and server.
Never commit the real ones.

## What you need

- A server on the local network that can run a Debian 13 container.
- A domain whose DNS provider [lego supports](https://go-acme.github.io/lego/dns/). The steps below use
  OVH as the example.
- On your computer: this repository, set up as in [the development guide](README.md), with `ssh` and
  `rsync`.

Choose the subdomain before the first publish. Browser data belongs to the address: see
[Keep the address](#keep-the-address).

## 1. Create the container

Create an unprivileged Debian 13 container with systemd, 1 GB of memory and 8 GB of disk. Give it a fixed
local IPv4 address. Do not forward any port of the router to it.

As root in the container, install the packages and create the user that publishes:

```shell
apt update
apt install nginx lego rsync openssh-server
adduser --disabled-password --gecos '' publisher
install -d -o publisher -g publisher /srv/hortinis /srv/hortinis/app /srv/hortinis/catalog
```

`publisher` has no password and no administrator rights. It can only change what is served.

## 2. Allow SSH by key

On your computer, create a key and show its public half:

```shell
ssh-keygen -t ed25519 -f ~/.ssh/hortinis
cat ~/.ssh/hortinis.pub
```

In the container, put that line in the user's authorized keys, after the word `restrict`:

```shell
install -d -m 700 -o publisher -g publisher ~publisher/.ssh
echo 'restrict ssh-ed25519 AAAA... you@computer' > ~publisher/.ssh/authorized_keys
chown publisher:publisher ~publisher/.ssh/authorized_keys
echo 'PasswordAuthentication no' > /etc/ssh/sshd_config.d/hortinis.conf
systemctl restart ssh
```

On your computer, add the server to `~/.ssh/config`:

```text
Host hortinis
  HostName 192.0.2.10
  User publisher
  IdentityFile ~/.ssh/hortinis
```

`ssh hortinis true` must succeed. Then add the target to `.env.local`:

```dotenv
HORTINIS_PUBLISH_TARGET=hortinis
```

## 3. Make the name resolve

At the DNS provider, add an `A` record for `hortinis.example.org` with the server's local address. Add no
`AAAA` record: an IPv6 address can be reachable from the internet.

Check it from a computer on the local network with `getent hosts hortinis.example.org`. When the name does
not resolve on some device, look for these:

- **The router blocks it.** Many routers drop public names that point to local addresses ("DNS rebind
  protection"). Add an exception for the name, or a local DNS entry on the router.
- **Android uses "Private DNS".** With a named provider it skips the router, so a local DNS entry on the
  router is not seen. Use the public `A` record, or set Private DNS to automatic or off.
- **Firefox uses DNS over HTTPS.** It skips the router in the same way. Use the public record, or add the
  name to the exceptions under Settings, Privacy & Security, DNS over HTTPS.

## 4. Get the certificate

### Create the limited DNS key

At OVH, open <https://eu.api.ovh.com/createToken/>, choose an unlimited validity and give the key only
these rights:

| Method | Path                                |
| ------ | ----------------------------------- |
| POST   | `/domain/zone/example.org/record`   |
| POST   | `/domain/zone/example.org/refresh`  |
| DELETE | `/domain/zone/example.org/record/*` |

Another provider has other settings: `lego dnshelp` lists the providers and `lego dnshelp -c <code>` their
settings.

Copy the repository's `deploy/` folder to the container, for example to `/root/deploy`. As root there:

```shell
install -d -m 700 /etc/hortinis
install -m 600 deploy/lego/lego.env.example /etc/hortinis/lego.env
nano /etc/hortinis/lego.env
```

Keep the `*.` in `HORTINIS_CERT_DOMAIN`. The wildcard covers one level: for `hortinis.garden.example.org`
use `*.garden.example.org`. The key can change the whole DNS zone, so it stays in this file only.

### Test, then request

Let's Encrypt limits real requests, so test with its staging service first. In a root shell:

```shell
set -a; . /etc/hortinis/lego.env; set +a
lego --accept-tos --server https://acme-staging-v02.api.letsencrypt.org/directory \
  --path /tmp/lego-test --email "$HORTINIS_CERT_EMAIL" --dns "$HORTINIS_CERT_DNS" \
  --domains "$HORTINIS_CERT_DOMAIN" run
rm -r /tmp/lego-test
```

When that succeeds, request the real one and close the shell:

```shell
install -d -m 700 /var/lib/hortinis-cert
lego --accept-tos --path /var/lib/hortinis-cert --email "$HORTINIS_CERT_EMAIL" \
  --dns "$HORTINIS_CERT_DNS" --domains "$HORTINIS_CERT_DOMAIN" run
exit
```

If lego waits for the DNS record until it gives up, the local DNS may be answering for the domain. Add
`--dns.resolvers 9.9.9.9:53` before `run`, and before `renew` in the service of step 6.

## 5. Configure nginx

nginx does not start without the certificate, so do this after step 4.

```shell
install -m 644 deploy/nginx/hortinis.conf /etc/nginx/sites-available/hortinis
nano /etc/nginx/sites-available/hortinis   # the real address and certificate names
ln -s ../sites-available/hortinis /etc/nginx/sites-enabled/hortinis
rm /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
```

lego names the files of `*.example.org` `_.example.org.crt` and `_.example.org.key`. Until the first
publish, the address answers 404. This step is for the first installation only: later, see
[After a change to `deploy/`](#after-a-change-to-deploy).

## 6. Renew automatically

```shell
install -m 644 deploy/lego/hortinis-cert.service deploy/lego/hortinis-cert.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now hortinis-cert.timer
systemctl start hortinis-cert.service
journalctl -u hortinis-cert.service -n 20
```

The log must say that no renewal is needed yet. The timer then runs daily, renews 30 days before the end
and reloads nginx after each run.

## After a change to `deploy/`

When the repository's `deploy/` folder changes, copy it to the container again. As root there, install what
changed.

The nginx file, with your address and your certificate's domain in place of `REAL.ADDRESS` and `REAL.DOMAIN`:

```shell
sed 's/hortinis\.example\.org/REAL.ADDRESS/g; s/example\.org/REAL.DOMAIN/g' \
  deploy/nginx/hortinis.conf > /etc/nginx/sites-available/hortinis
nginx -t && systemctl reload nginx
```

`REAL.DOMAIN` is `HORTINIS_CERT_DOMAIN` without the `*.`.

The renewal units:

```shell
install -m 644 deploy/lego/hortinis-cert.service deploy/lego/hortinis-cert.timer /etc/systemd/system/
systemctl daemon-reload
systemctl restart hortinis-cert.timer
systemctl start hortinis-cert.service
```

If you needed `--dns.resolvers` in step 4, add it to the service again before the last three commands. Leave
`/etc/hortinis/lego.env` alone: it holds your key.

## Publish the app

```shell
scripts/publish.sh app
```

It needs a commit without uncommitted or untracked files, `work/` aside. It runs `pnpm validate`, sends the
tested build, switches to it and lists the versions kept. If it fails or you stop it, the live version stays:
run it again.

The server keeps the last five versions. It also keeps the one that was live just before, which can be an
older one after a rollback, until the next publish.

Open devices offer the new version the next time they check.

## Publish a catalog

```shell
scripts/publish.sh catalog ../hortinis-plants/local-output/internal-preview-2026.12.22-internal-r13-mobile
```

Use the `-mobile` folder, which has the smaller photos. The command checks every file before it sends
anything. Publish the app before a catalog that needs it. To return to an earlier catalog, publish its
folder again.

The catalog is not cleared for distribution. It stays on the local network: before the address ever opens to
the internet, delete `/srv/hortinis/catalog/current` and the `/catalog/` block of the nginx configuration.

## Go back

```shell
scripts/publish.sh rollback                      # the version published before the live one
scripts/publish.sh rollback 2026-12-31-f56a79c   # a version by name
```

When the version is not on the server, the command changes nothing and lists the versions there. "Before"
follows the order of publishing: if you went back from version 5 to version 4 and then published version 6, a
plain `rollback` goes to version 5. Name version 4 instead.

A rollback changes the app only, never the catalog or the garden data. Devices receive it as a new version,
even those that never had the version you left: restarting them is harmless.

## Install on a device

Connect to the local network and open `https://hortinis.example.org`. Install before creating a garden,
above all on an iPhone, where the installed app does not share data with the browser.

- **Android, Chrome:** the menu, then **Add to Home screen** or **Install app**.
- **Android, Firefox:** the menu, then **Add to Home screen** or **Install**.
- **iPhone or iPad:** the Share button, then **Add to Home Screen**.
- **Computer, Chrome or Edge:** the install icon in the address bar.
- **Computer, Firefox:** use it in a tab, with a bookmark.

Then check that it works offline: open the app, wait a minute, close it completely, turn on airplane mode and
open it again. The garden walk must appear.

## When a renewal fails

An expired certificate stops updates, catalog downloads and first visits. Installed apps keep working
offline with their data. Do not clear the browser's data to "fix" it: that deletes the gardens.

`systemctl --failed` lists `hortinis-cert.service` after a failure. Read why, and see the end date:

```shell
journalctl -u hortinis-cert.service -n 50
openssl x509 -enddate -noout -in /var/lib/hortinis-cert/certificates/_.example.org.crt
```

- **The provider refuses the key:** it expired or was revoked. Create a new one, as in step 4, and replace it
  in `/etc/hortinis/lego.env`.
- **The DNS record does not appear in time:** try again later, or see the resolver note in step 4.
- **Too many requests:** wait for the time that the message gives.
- **nginx did not reload:** the certificate may be new while browsers still get the old one. `nginx -t` says
  what is wrong. The unit fails each day until the reload works.

After a correction, run `systemctl start hortinis-cert.service`. Look at the end date from time to time:
nothing warns you.

## Keep the address

Each browser ties the gardens to the address. At another address, or another subdomain, the app starts empty.
Moving needs the export of [milestone 10](garden-walk.md#10-export-and-restore-a-whole-garden), so
do not change the address before it exists. A new server behind the same address is fine: set it up with this
guide and publish again.

## Try it in a local container

To test a change to `deploy/` or `scripts/publish.sh` without the server, run a `debian:13` container with
nginx, rsync, SSH and a self-signed certificate at the paths of `hortinis.conf`. An exported
`HORTINIS_PUBLISH_TARGET` takes precedence over `.env.local`.
