# Private Photo Gallery

A personal, password-protected photo viewer. The website is hosted by Netlify; original photos remain in a **private GitHub repository** and are retrieved only by server-side Netlify Functions after authentication.

## Important privacy facts

- Do **not** put original photos inside `public/`. Anything in `public/` is published by Netlify.
- Keep the photo repository private.
- Keep `GITHUB_TOKEN`, `GALLERY_PASSWORD`, and `SESSION_SECRET` only in Netlify environment variables (and in a local `.env` file only if testing locally). Never commit them.
- Netlify's servers and GitHub's servers necessarily process/store the photos. This design avoids a separate image-hosting provider, but it does not mean the hosting providers cannot technically access data they host.
- An authorized viewer can still screenshot or save a photo.
- This starter uses a signed, HttpOnly cookie. It is not a replacement for a professional security audit.

## 1. Create a private photo repository

Create a separate **private** GitHub repository for your photos. Add a folder named `photos` at its root and upload your images there, for example:

```
photos/
  2026/
    birthday.jpg
    trip.png
  family/
    photo-01.webp
```

Supported formats: JPG/JPEG, PNG, WebP, GIF, AVIF. The gallery lists images recursively.

Keep the repository private. Do not make it public to make the gallery work.

## 2. Create a GitHub fine-grained token

Create a fine-grained personal access token restricted to the photo repository. Grant only **Contents: Read-only** permission. No write access is needed. Set an expiry date and rotate the token periodically.

GitHub may change its token UI; use the current GitHub Settings > Developer settings > Personal access tokens > Fine-grained tokens flow.

## 3. Deploy this website to Netlify

1. Upload this project to a separate GitHub repository (the website repository can be public; it contains no photos or secrets).
2. In Netlify, choose **Add new site > Import an existing project** and connect the website repository.
3. Netlify should detect `netlify.toml`. Build command can be left blank; publish directory is `public`.
4. In Netlify Site configuration > Environment variables, add:

| Variable | Value |
|---|---|
| `GALLERY_PASSWORD` | A long, unique password |
| `SESSION_SECRET` | A random secret of at least 32 characters |
| `GITHUB_TOKEN` | Your fine-grained read-only token |
| `GITHUB_OWNER` | Your GitHub username or organization |
| `GITHUB_REPO` | The private photo repository name |
| `GITHUB_BRANCH` | Usually `main` |
| `GITHUB_PHOTO_DIR` | `photos` |

Generate a strong session secret locally with one of these commands:

```bash
# macOS / Linux
openssl rand -hex 32

# Windows PowerShell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
```

5. Redeploy after adding environment variables.

## 4. Add and view photos

Upload photos to the `photos/` folder in your **private photo repository**. The gallery reads the repository when you open it; refresh the page after adding photos.

## 5. Local development (optional)

Install Node.js (LTS), then:

```bash
npm install
```

Copy `.env.example` to `.env`, fill in the real values, then:

```bash
npm run dev
```

Never commit `.env`.

## Security notes and limitations

- The login function compares the supplied password to `GALLERY_PASSWORD` on the server.
- Sessions are signed with `SESSION_SECRET` and stored in an HttpOnly, Secure-in-production, SameSite=Strict cookie.
- Image responses are `private, no-store`; the function verifies the session before retrieving a Git blob.
- GitHub token is used only by Netlify Functions. It is never sent to browser JavaScript.
- This starter has basic login throttling per warm function instance. Serverless instances can scale independently, so this is not a complete distributed brute-force defense. Use a long password and consider adding a managed edge/WAF rate limit before exposing the site widely.
- GitHub's Contents and Git Blobs APIs have size and rate limits. This is suitable for a modest personal library, not a huge photo archive. Large originals may need a different private storage architecture.
- Browser cache, screenshots, downloaded copies, and device backups are outside the server's control.
- If you lose the session secret, existing sessions become invalid. Set a new secret and redeploy.
