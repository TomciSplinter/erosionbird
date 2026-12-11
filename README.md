# 2027 bird

A scroll-driven 3D world of the shaggy white 2027 bird (the erosion bird) on a foggy snow summit above a sea of clouds.

- Scroll to move the camera through eight chapters: arrival, the summit, the face, inversion, the fold, dilation, recursion and 2027.
- Tap or click the snow to make the bird walk there (W A S D also works).
- Sound is off until you turn it on in the bottom right corner. The soundtrack (`music.mp3`) loops and slows down in the dilation chapter.

Built with three.js r160 (loaded from a CDN) and plain JavaScript, with no build step.

- `index.html` is the page and the script loader.
- `world.js` contains the scene, the bird, the camera and the chapters.
- `shaders.js` holds the GLSL.
- `assets.js` has the inlined horizon panorama and stills, generated with Higgsfield.
- `poster.jpg` is the fallback picture shown when WebGL isn't available.

## Run it

Serve the folder with any static server, for example `python3 -m http.server`, then open `http://localhost:8000`. It also works as-is on GitHub Pages.
