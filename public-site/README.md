# LeafPulse OBD — Public Showcase & Privacy Policy Kit

This folder is **100% standalone and contains zero application source code, AI models, or billing logic**. Use it to host your public marketing page and Google Play Privacy Policy URL while keeping your main `Leaf-Pulse-OBD` repository **Private**.

## Live Published Links

- **Live Interactive Web Demo:** https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/
- **Public Marketing Showcase:** https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/showcase/
- **Google Play Privacy Policy URL:** https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/privacy.html

## 60-Second GitHub Pages Setup

1. Make your main `Leaf-Pulse-OBD` repository **Private** on GitHub (**Settings → General → Danger Zone → Change visibility → Make private**).
2. Create a new **Public** repository named `leafpulse-site` (or any public name you prefer).
3. Upload the **contents** of this `public-site/` folder (`index.html`, `privacy.html`, `.nojekyll`, and `assets/`) to the root of that public repository.
4. In the new public repository, go to **Settings → Pages → Build and deployment → Branch: `main` / `/ (root)` → Save**.
5. Once live (usually ~60 seconds):
   - **Public Website:** `https://<your-username>.github.io/leafpulse-site/`
   - **Google Play Privacy Policy URL:** `https://<your-username>.github.io/leafpulse-site/privacy.html`

## Adding Your Google Play Store Link Later

Once your Google Play listing is published, replace `#get-app` on the `Google Play Release` / CTA buttons in `index.html` with:
`https://play.google.com/store/apps/details?id=com.leafpulse.obd`
