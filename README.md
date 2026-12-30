# Infinite Walking Bass

Walking bass, playing in the background forever.

- `src/lib/` writes the line (chords, notes, fills, articulation).
- `src/components/Player.svelte` keeps time with Tone.js and hands each note
  to the sound engine.
- `dsp/` is the sound engine: a modelled upright bass in Rust (plucked
  strings as waveguides, a resonant body, tone controls, compressor, room).
  It is compiled to `public/bass.wasm` and runs in an AudioWorklet
  (`public/bass-worklet.js`); `src/audio/BassRig.js` is the page's side.

```sh
npm install
npm run dev          # the page, on localhost:5000 (the Sound button opens the dials)
npm test             # the line generator and the note conversion
npm run analyze      # how the lines measure up against the corpus
```

## The sound engine

`public/bass.wasm` is committed, so `npm run build` (and the Vercel deploy)
needs no Rust. After changing anything under `dsp/`, rebuild it and commit
the new file:

```sh
npm run build:wasm   # needs Rust with the wasm32-unknown-unknown target
npm run test:dsp     # tuning, limits and silence, natively
npm run render       # two choruses through the engine into render.wav
npm run render -- --preset gut --set sustain=2,attack=0.7 --out gut.wav
npm run build && npm run check:page   # the page in headless Chrome, muted
```

The dials in `src/audio/settings.js` reach the engine by name: a dial the
engine should hear is added there, to `dials!` in `dsp/src/engine.rs` with
the same resting value, and to a group in `src/components/Dials.svelte`.
The voices (`PRESETS`, in `settings.js`) are the default with some dials
moved.

---

*What follows is the Svelte template's own README.*

# svelte app

This is a project template for [Svelte](https://svelte.dev) apps. It lives at https://github.com/sveltejs/template.

To create a new project based on this template using [degit](https://github.com/Rich-Harris/degit):

```bash
npx degit sveltejs/template svelte-app
cd svelte-app
```

*Note that you will need to have [Node.js](https://nodejs.org) installed.*


## Get started

Install the dependencies...

```bash
cd svelte-app
npm install
```

...then start [Rollup](https://rollupjs.org):

```bash
npm run dev
```

Navigate to [localhost:5000](http://localhost:5000). You should see your app running. Edit a component file in `src`, save it, and reload the page to see your changes.

By default, the server will only respond to requests from localhost. To allow connections from other computers, edit the `sirv` commands in package.json to include the option `--host 0.0.0.0`.

If you're using [Visual Studio Code](https://code.visualstudio.com/) we recommend installing the official extension [Svelte for VS Code](https://marketplace.visualstudio.com/items?itemName=svelte.svelte-vscode). If you are using other editors you may need to install a plugin in order to get syntax highlighting and intellisense.

## Building and running in production mode

To create an optimised version of the app:

```bash
npm run build
```

You can run the newly built app with `npm run start`. This uses [sirv](https://github.com/lukeed/sirv), which is included in your package.json's `dependencies` so that the app will work when you deploy to platforms like [Heroku](https://heroku.com).


## Single-page app mode

By default, sirv will only respond to requests that match files in `public`. This is to maximise compatibility with static fileservers, allowing you to deploy your app anywhere.

If you're building a single-page app (SPA) with multiple routes, sirv needs to be able to respond to requests for *any* path. You can make it so by editing the `"start"` command in package.json:

```js
"start": "sirv public --single"
```

## Using TypeScript

This template comes with a script to set up a TypeScript development environment, you can run it immediately after cloning the template with:

```bash
node scripts/setupTypeScript.js
```

Or remove the script via:

```bash
rm scripts/setupTypeScript.js
```

## Deploying to the web

### With [Vercel](https://vercel.com)

Install `vercel` if you haven't already:

```bash
npm install -g vercel
```

Then, from within your project folder:

```bash
cd public
vercel deploy --name my-project
```

### With [surge](https://surge.sh/)

Install `surge` if you haven't already:

```bash
npm install -g surge
```

Then, from within your project folder:

```bash
npm run build
surge public my-project.surge.sh
```
