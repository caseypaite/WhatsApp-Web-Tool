# Release Process

Releases are delivered through Docker images and the production compose stack.

## 1. Validate locally

Use the existing repository commands:

```bash
cd backend && npm test
cd frontend && npm run build
```

## 2. Publish images

Images are published automatically by `.github/workflows/docker-publish.yml`:

- triggers on every push to `main`, on `v*.*.*` tags, and manually via `workflow_dispatch`
- builds and pushes `linux/amd64` + `linux/arm64` images to `ghcr.io/caseypaite/whatsapp-web-tool-backend` and `.../whatsapp-web-tool-frontend`
- tags: `latest` (default branch), short commit SHA, and semver on tagged releases

`docker-compose/docker-compose.yml` and `docker-compose/docker-compose.release.yml` both pull these GHCR images by default (`ghcr.io/${GHCR_NAMESPACE:-caseypaite}/whatsapp-web-tool-{backend,frontend}:${IMAGE_TAG:-latest}`).

`docker-compose/build-and-push-platform.sh` (manual multi-arch build/push to Docker Hub) still exists as a legacy fallback, but isn't part of the normal release path — a push to `main` is enough for the GHCR images to update on their own.

## 3. Production stack expectations

`docker-compose/docker-compose.yml` should:

- pull published images
- not build from source
- apply schema sync on backend startup
- seed required roles/settings/admin data

## 4. Restart production

```bash
docker compose --env-file docker-compose/.env -f docker-compose/docker-compose.yml pull backend frontend
docker compose --env-file docker-compose/.env -f docker-compose/docker-compose.yml up -d backend frontend
```

## 5. Release checklist

- backend tests pass
- frontend build passes
- GHCR image build (`.github/workflows/docker-publish.yml`) succeeded for the merge commit
- compose restart succeeds
- backend health endpoint responds
- root admin WhatsApp session starts cleanly
- persisted user sessions reload without racing the root session

Note: `.github/workflows/version-bump.yml` auto-increments the patch version in both `package.json`s on every push to `main`, so the version shown in-app always tracks what's actually deployed without a manual bump step.

## 6. Packaging rules

Do not publish:

- `.env`
- `node_modules`
- uploads
- `.wwebjs_auth`
- database volumes

The runtime state should stay in persistent volumes managed by the deployment environment.
