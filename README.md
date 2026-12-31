# Level Scout

A private iPhone web app that records video, still pictures, location and camera direction, to use as reference for game levels.

- Everything stays on the phone until you share it. There is no server and there are no accounts.
- The only outside connection is map pictures from OpenStreetMap. You can turn them off in Settings.
- No build step. Upload the files as they are and turn on GitHub Pages.
- Deleting the app icon from the phone deletes all recordings.

Never upload recordings, `location.json` files or picture sheets to this repository. It is public.

## Files

- `index.html`, `style.css` - the screens
- `logic.js` - distance, compass and picture timing
- `db.js` - saving on the phone
- `export.js` - picture sheets, map image, `location.json`, video files
- `app.js` - camera, recording, buttons
- `sw.js` - lets the app open with no signal
- `leaflet.js`, `leaflet.css` - map tool (license in `leaflet-license.txt`)

Room for version 2: `tags` on every still and recording, an empty `areas` store in `db.js`, and a `#tags` spot on the recording screen.

