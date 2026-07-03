# Privacy Shield 🛡️

Privacy Shield is a Chrome extension that keeps your screen private by watching the camera feed and applying a protective overlay when someone else appears in view.

## Highlights ✨

- 📷 Camera-based face detection
- ✅ One-click protection toggle from the popup
- 🎛️ Multiple protection modes: blur, popup, block, overlay
- 🔢 Person limit control
- ⏸️ Pause protection on specific sites
- 🔊 Optional sound alerts
- 🔔 Optional desktop notifications
- 📝 Activity logging
- 📊 Threat counters and usage stats
- 👤 Face registration support for trusted users

## How It Works ⚙️

1. Open the popup and turn protection on.
2. The extension stores the enabled state in Chrome storage.
3. Existing tabs receive the new state immediately.
4. The content script opens the camera and checks the video feed.
5. If an unknown viewer is detected, the chosen protection mode activates.
6. Turning protection off stops the camera and removes the overlay.

## Installation 📦

1. Open `chrome://extensions/`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select `C:\Users\HP\Downloads\web_extension`

## Daily Use 🚀

1. Click the extension icon.
2. Toggle protection on.
3. Allow camera access when prompted.
4. Keep the page open while protection is active.
5. Toggle protection off when you are done.

## Pages And Tools 🧩

- Popup UI: `popup.html`, `popup.css`, `popup.js`
- Face registration page: `face-registration.html`, `face-registration.css`, `face-registration.js`
- Test page: `test-page.html`

## Core Files 📁

- `manifest.json` - Extension configuration and content script wiring
- `background.js` - Stats, logs, notifications, and message handling
- `content-working.js` - Camera access, face detection, and protection overlays
- `content.css` - Shared page styling for injected UI
- `popup.js` - Toggle, limits, mode changes, and site controls

## Permissions 🔐

The extension uses:

- `storage` for settings and stats
- `activeTab` for tab-aware control
- `tabs` for broadcasting state to open tabs
- `<all_urls>` host access so the content script can run on any site

## Saved Data 💾

### Sync storage

- `enabled`
- `personLimit`
- `protectionMode`
- `soundAlert`
- `showNotification`
- `logActivity`
- `pausedSites`

### Local storage

- `threatsBlocked`
- `activeTime`
- `sitesProtected`
- `activityLogs`
- `registeredUsers`

## Protection Modes 🎨

- `blur` - blurs the whole page
- `popup` - shows an alert panel
- `block` - covers the screen with a blocking panel
- `overlay` - shows a scanline-style privacy overlay

## File Map 🗂️

- `background.js`
- `content-blazeface.js`
- `content-simple.js`
- `content-working.js`
- `content.css`
- `face-registration.css`
- `face-registration.html`
- `face-registration.js`
- `icons/`
- `manifest.json`
- `popup.css`
- `popup.html`
- `popup.js`
- `README.md`
- `test-page.html`

## Troubleshooting 🛠️

- If the camera stays on, reload the page and toggle protection again.
- If enabling protection seems to do nothing on an open tab, reopen the tab or reload the extension.
- If camera permission is blocked, check `chrome://settings/content/camera`.
- If face detection seems inconsistent, test in good lighting and with the face centered.

## Notes 🌟

- The active manifest uses `content-working.js`.
- The repo keeps documentation in this single `README.md`.
- The extension is organized so it can be reviewed, tested, and shared cleanly on GitHub.
