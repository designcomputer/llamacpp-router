// The llama.cpp router kind (`designcomputer.llamacpp-router.router`): a model provider for a llama.cpp router endpoint — the
// OpenAI-compatible API of a `llama-server` router (`/v1/models`, `/v1/chat/completions`). Made by a person with the
// endpoint's address and a key (a local router takes any key). Its models are the router's presets, listed live with
// their loaded state; a session set to an unloaded model runs on whatever the router has loaded (the worker's request
// code, `worker.ts`).

import { editor, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { llamacppRouterPlugin } from "./plugin.ts";

/** The pi-ai provider id of the router's models (the kind's own). */
export const ROUTER_PROVIDER = "llamacpp-router" as ProviderTypeId;

/**
 * A llama.cpp router endpoint: its OpenAI-compatible address (`baseUrl`, e.g. `http://host:8081` or
 * `http://host:8081/v1`) and a key (a local router takes any; an empty one sends none).
 */
export const RouterKind = llamacppRouterPlugin.thing("router", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({
		baseUrl: str({ min: 1, max: 2000 }),
		apiKey: opt(str({ max: 2000 })),
	}),
});
