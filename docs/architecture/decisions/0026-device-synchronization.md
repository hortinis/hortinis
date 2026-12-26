# ADR-0026: Synchronization between devices

- Status: Accepted; not implemented yet
- Date: 2026-12-26

## Context

The owner wants to use the same gardens on more than one device. The users are the owner or a
few people who trust each other, so there are no accounts or roles. Editing on two devices
between syncs should be rare, but must not lose work silently. Live updates are not needed.
Devices reach the server on the home network only and work offline everywhere else.

Transactions protect the links between records on one device. They cannot stop two offline
devices from making edits that are each valid but clash once combined.

## Decision

### Store

- A small sync service runs beside the application, at the same HTTPS address. It stores one
  file and keeps its last few versions. It has no garden logic and cannot read the file.
- The file holds all gardens in the versioned format of the backup (Garden walk milestone 10),
  so a new garden needs no extra step to reach another device.
- The file is encrypted in the browser with Web Crypto. The first device creates the key, and
  the gardener enters it on another device as a pairing code. A lost key cannot be recovered,
  but every device keeps its own readable data.
- An upload succeeds only if the stored file is still the version the device downloaded.
  Otherwise the device downloads and merges again.

### Merge

Each device keeps a copy of the data as of its last sync and compares both sides with it:

| Since the last sync           | Result                           |
| ----------------------------- | -------------------------------- |
| Nothing changed               | Nothing to do                    |
| Only this device changed      | Upload                           |
| Only the other device changed | Download and replace             |
| Both changed                  | Merge, repair, save, then upload |

- Records are merged by ID, and a season draft by row. The comparison finds additions, edits
  and deletes, so records carry no change times and deletes leave no markers.
- When both sides edited the same record, the last device to sync wins. When one side deleted a
  record that the other edited, the delete wins.
- The merge and repair are pure `*.rule.ts` functions. The clash decision is one function.
- The merged data and the new last-synced copy are saved in one transaction, only if the local
  data has not changed since the merge read it. An interrupted sync can run again safely.
- A device without a last-synced copy, such as a newly paired one, combines both sides and
  deletes nothing. If the service has no file, the device uploads its own data.

### Repair

After a merge, the data must satisfy the same rules as data written on one device:

| Clash                                               | Result                                         |
| --------------------------------------------------- | ---------------------------------------------- |
| Planting removed on one device, worked on the other | The removal wins and its linked records go too |
| Same task marked done on both                       | One Done entry stays                           |
| Same crop project recorded on both                  | Both plantings stay and the project links one  |
| Two spaces placed over each other                   | Both stay and the last to sync leaves the plan |
| Same suggestion or precaution accepted on both      | One task stays                                 |

A short notice tells the gardener when a clash changed something.

### Behavior

- Sync runs on opening, on reconnecting, shortly after a change and on request. When the
  service is unreachable the application works as usual and tries again later.
- A device that finds a file in a newer format than it knows does not sync and asks to be
  updated.
- The catalog, the current garden and each garden's last space are not synchronized. Each
  device imports the catalog itself.

## Alternatives considered

- **Files passed by hand** need no service but are easy to forget.
- **Dropbox or a similar provider** needs sign-in and tokens in the application and ties it to
  one provider.
- **Dexie Cloud** adds a runtime dependency and a service that can read the gardens unless
  encryption is added, and Hortinis would still need its own repair rules.
- **Direct connections between devices** need both devices open at the same time.
- **A change time on every record** would let the latest edit win, but needs a hook on every
  write and correct clocks. It can be added later as an optional field: the latest edit wins
  when both sides have a time, and the last device to sync wins otherwise.

## Consequences

- An edit made earlier but synchronized later can replace a newer edit of the same record.
- Each device stores its garden data twice.
- A mistake is synchronized like any other change, so backup is still needed.
- Every new garden-owned table must be added to the synced format, the merge and the repair.
- The service is one more thing for the owner to run and update.
