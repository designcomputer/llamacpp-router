// The llama.cpp router on a session's worker: its kind and its request code — pi-ai's openai-completions, sent to the
// router's base with the key `authorize` gives. The model list comes from the server (the router's `/v1/models`), so
// `getModels` lists nothing here.
//
// The loaded-model fallback: the router refuses a request for a model it has not loaded (`400 "model is not loaded"`),
// so before each request the code asks the router which model it has loaded and, when the requested model is not among
// them, sends the request to the first one it has (router order). The list is read from the router's `/v1/models`,
// cached per base for a few seconds. The read is async, so it happens on the stream's first iteration, before any
// event is emitted; when the router can't be read, the request goes out for the model it was made for (and fails on its
// own, as it would without the fallback).

import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	type Model,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { ROUTER_PROVIDER, RouterKind } from "./contract.ts";

/** How long the router's loaded models are kept before they are read again. */
const CACHE_MS = 5_000;
/** How long a read of the router's `/v1/models` has to answer. */
const READ_TIMEOUT_MS = 5_000;

/** A model of any of the router's APIs (it speaks openai-completions; the request code is generic over the API). */
type RouterModel = Model<Api>;

/** `baseUrl` as the router's OpenAI-compatible base: with a trailing `/v1`. */
function normalizeBaseUrl(baseUrl: string): string {
	const trimmed = baseUrl.replace(/\/+$/, "");
	return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

/** The router's loaded models, per base, with when they were read. */
const loadedCache = new Map<string, { readonly loaded: string[]; readonly at: number }>();

/** The router's loaded models now (router order); throws when the router can't be read. */
async function loadedModels(baseUrl: string): Promise<string[]> {
	const now = Date.now();
	const cached = loadedCache.get(baseUrl);
	if (cached !== undefined && now - cached.at < CACHE_MS) return cached.loaded;
	const base = normalizeBaseUrl(baseUrl);
	const response = await fetch(`${base}/models`, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
	if (!response.ok) throw new Error(`the router answered ${response.status} to ${base}/models`);
	const payload = (await response.json()) as { data?: unknown };
	const data = Array.isArray(payload.data) ? payload.data : [];
	const loaded = data
		.map((entry) => {
			const model = entry as { id?: unknown; status?: { value?: string } } | null;
			return model?.status?.value === "loaded" && typeof model.id === "string" ? model.id : undefined;
		})
		.filter((id): id is string => id !== undefined);
	loadedCache.set(baseUrl, { loaded, at: now });
	return loaded;
}

/** The model a request actually runs on: the requested model when it is loaded, else the first loaded (router order). */
export async function effectiveModel(model: RouterModel): Promise<RouterModel> {
	let loaded: string[];
	try {
		loaded = await loadedModels(model.baseUrl);
	} catch {
		return model;
	}
	if (loaded.length === 0 || loaded.includes(model.id)) return model;
	return { ...model, id: loaded[0] };
}

/** A minimal error message for a request that fails before it streams (the router's own errors come through the stream). */
function setupErrorMessage(model: RouterModel, error: unknown): AssistantMessage {
	return {
		role: "assistant",
		content: [],
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "error",
		errorMessage: error instanceof Error ? error.message : String(error),
		timestamp: Date.now(),
	};
}

/**
 * Runs `run` for the model that is actually loaded, forwarding its events onto a fresh stream: the substitution is an
 * async read of the router's `/v1/models`, so it happens on the stream's first iteration, before any event is emitted.
 */
function substituted<TOptions>(
	run: (model: RouterModel, context: TranscriptContext, options?: TOptions) => AssistantMessageEventStream,
): (model: RouterModel, context: TranscriptContext, options?: TOptions) => AssistantMessageEventStream {
	return (model, context, options) => {
		const out = createAssistantMessageEventStream();
		void (async () => {
			let effective = model;
			try {
				effective = await effectiveModel(model);
			} catch {
				effective = model;
			}
			try {
				const inner = run(effective, context, options);
				let result: AssistantMessage | undefined;
				for await (const event of inner) {
					out.push(event);
					if (event.type === "done") result = event.message;
					else if (event.type === "error") result = event.error;
				}
				if (typeof inner.result === "function") result = await inner.result();
				out.end(result);
			} catch (error) {
				const message = setupErrorMessage(effective, error);
				out.push({ type: "error", reason: "error", error: message });
				out.end(message);
			}
		})();
		return out;
	};
}

/** The router's request code: pi-ai's openai-completions, sent to the router's base, with the loaded-model fallback. */
function routerProvider(): Provider {
	const streams = openAICompletionsApi();
	return {
		id: ROUTER_PROVIDER,
		name: "llama.cpp router",
		auth: { apiKey: { name: "API key", resolve: async () => undefined } },
		chatApis: ["openai-completions"],
		// The list comes from the server (the router's `/v1/models`), not here.
		getModels: () => [],
		stream: substituted(streams.stream),
		streamSimple: substituted(streams.streamSimple),
	};
}

export default defineFacet((_host, self) => {
	thingHarness(self, RouterKind);
	self.contribute(ModelProviderCode, [{ kind: RouterKind.name, load: async () => routerProvider() }]);
});
