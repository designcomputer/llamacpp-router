# llama.cpp router

> **Independent Pi Roam plugin:** designcomputer created this plugin to solve our own shared-development-host problem. We are sharing it for others who might find it useful. **Pi Roam is currently in alpha release**, so APIs and compatibility may change. This is not an official Pi Roam or Earendil release.

A Pi Roam model provider for a llama.cpp router fronting one llama.cpp model host. It lists the router's presets from its OpenAI-compatible `/v1/models` endpoint, including their live loaded/unloaded state. When a session requests a preset that is not loaded, the plugin sends that request to the first currently loaded model in router order instead of returning `400: model is not loaded`.

## Why this plugin exists

This plugin was made for a shared development host, such as one llama.cpp host with an RTX 6000 Pro Blackwell, used by more than one person. The loaded preset can change between people and sessions, and a session or isolated event can have defaults that name a different preset.

Without fallback, those sessions fail with `400: model is not loaded` even though the host is available and another preset is ready to answer. The plugin keeps the selected preset visible in the session settings, but routes the actual request to the model the router currently has loaded.

The fallback is deliberately limited to request routing:

- It does not load a preset or change which preset the router has loaded.
- It uses the first loaded model reported by the router, in router order.
- If the router cannot be read, the request is sent as requested and the router's own error is returned.
- If no model is loaded, there is no model to run on and the request can still fail.

## Setup

### 1. Configure the llama.cpp router

Use one model host behind the router and expose the OpenAI-compatible endpoints `/v1/models` and `/v1/chat/completions`.

For the one-host, no-autoload setup this plugin was built for, configure the router with `max_instances: 1` and `models_autoload: false`. Any preset may be loaded at a given time. The `/v1/models` response should include each model's `id` and `status.value`, with `loaded` or `unloaded`, so the provider can show live state.

A local router can accept any API key. The plugin also allows an empty key when no key is needed.

You can check the endpoint directly:

```sh
curl http://designcomputer:8081/v1/models
```

### 2. Install and enable the Pi Roam plugin

From the Plugins page in Pi Roam, choose **Add plugin** and use the folder `/home/designcomputer/llamacpp-router`, then turn on `designcomputer.llamacpp-router`.

The equivalent command-line steps are:

```sh
pi-roam plugin install /home/designcomputer/llamacpp-router
pi-roam plugin on designcomputer.llamacpp-router
```

### 3. Add the router as a model provider

1. Open the place's **Settings**. Choose **Global** or **Root** if the provider should be available to sessions below that place.
2. Choose **+ New → llama.cpp router**.
3. Give the provider a name, such as `designcomputer llama.cpp router`.
4. Enter the router address, for example `http://designcomputer:8081`. A trailing `/v1` is accepted too.
5. Enter an API key if the router requires one, or leave it blank for a local router that accepts any key.
6. Choose **Make**.

The provider reads `/v1/models` every 30 seconds while it is live. Its Settings also offers **Refresh models**. The model picker marks unloaded presets with the model that a request will run on.

### 4. Use it and remove any duplicate static provider

Select the router provider and a preset in a session or project's session defaults. Selecting an unloaded preset is safe with a readable router and a loaded fallback model: the request runs on the loaded model.

If you previously added a static `llamacpp` entry to `models.json`, remove that entry after the router provider works. Keeping both creates duplicate providers in the picker.

## Develop

Node.js 26.15.1 or newer is required by this plugin and the Pi Roam checker.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```
