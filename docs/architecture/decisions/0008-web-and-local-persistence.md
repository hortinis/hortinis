# ADR-0008: Web application and local persistence

- Status: Accepted; narrowed to the standalone web application

## Decision

- Deliver a client-rendered Angular PWA using standalone components and strict TypeScript.
- Use the Angular service worker for application-shell caching.
- Store local working data in IndexedDB through Dexie.
- Version schemas and use migrations that preserve gardens. Until the first
  release this is suspended (2026-11-29): the schema stays at a single version that is edited
  in place, and existing development installs may need their local database deleted.
- Keep business rules independent of Angular and persistence. Coordinating services
  may use Angular dependency injection; dedicated persistence components own
  IndexedDB access and transactions.

## Consequences

The application can reload its cached shell offline. Browser storage can still be
evicted. Synchronization between devices is planned in
[ADR-0026](0026-device-synchronization.md); IndexedDB stays each device's working copy.
