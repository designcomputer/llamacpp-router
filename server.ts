// The llama.cpp router on the server: each thing's connection (address and key), its presets listed live from the
// router's `/v1/models` with their loaded state, and `authorize`. The router is a llama.cpp router
// (`max_instances: 1`, `models_autoload: false`): it refuses a request for a model that is not loaded, so the list
// shows every preset and marks the unloaded ones with what a session set to them will actually run on (the first
// loaded model, router order — the worker's request code does the retry, `worker.ts`).
//
// The list is polled while the thing is live (every `POLL_MS`), and again by a person's Refresh. A poll that fails
// keeps the last list (and its refresh time); the first failure with no list yet shows why. `signInAgain` is refused:
// a local router takes any key, there is nothing to sign in to.

import {
	type Context,
	defineFacet,
	epochOf,
	invalid,
	type JsonValue,
	method,
	obj,
	sleep,
	str,
	ThingId,
	unknown,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	ModelCatalog,
	ModelId,
	type ModelInfo,
	ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { ROUTER_PROVIDER, RouterKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { llamacppRouterPlugin } from "./plugin.ts";

/** How often the router's model list is polled while a thing is live. */
const POLL_MS = 30_000;
/** How long a poll has to answer. */
const POLL_TIMEOUT_MS = 10_000;
/** A context window for a preset the router does not report one for. */
const DEFAULT_CONTEXT = 131_072;

/** The router's `/v1/models` row, as the router gives it. */
type RouterModel = {
	id?: string;
	context_length?: number;
	status?: { value?: string };
	architecture?: { input_modalities?: string[] };
};

/** What the thing shows of its router: nothing yet, its list (with definitions and refresh time), or why it can't be read. */
type Listing =
	| { readonly kind: "none" }
	| {
			readonly kind: "listed";
			readonly infos: ModelInfo[];
			readonly definitions: ReadonlyMap<string, JsonValue>;
			readonly refreshedAt: ModelsRefreshedAt;
	  }
	| { readonly kind: "failed"; readonly catalog: ModelCatalog };

/** Nothing shown yet. */
const NO_LISTING: Listing = { kind: "none" };
/** The list is readable. */
const LISTED: ModelCatalog = { kind: "listed" };
/** A live catalog never fetched yet. */
const NOT_REFRESHED: ModelsRefreshedAt = { kind: "never" };

/** Each router's connection (its address and key), set at make. */
const Connections = llamacppRouterPlugin.table("connections", {
	version: 1,
	columns: { thing: ThingId, baseUrl: str(), apiKey: str() },
	key: ["thing"],
});

/** The connections' store (server code of this plugin). */
const ConnectionStore = llamacppRouterPlugin.local("connection-store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ thing: ThingId, baseUrl: str(), apiKey: str() })),
		get: method(obj({ thing: ThingId }), obj({ baseUrl: str(), apiKey: str() })),
		remove: method(obj({ thing: ThingId })),
	},
});

/** The router's prompt cache settings. */
const PromptCacheValue = llamacppRouterPlugin.thingValue(RouterKind, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

/** The router's live list and definitions, per thing. */
const RouterState = llamacppRouterPlugin.local("router-state", {
	version: 1,
	params: { thing: ThingId },
	members: {
		rows: ModelRows,
		catalog: ModelCatalog,
		refreshedAt: ModelsRefreshedAt,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
	},
});

/** `baseUrl` as the router's OpenAI-compatible base: with a trailing `/v1`. */
function normalizeBaseUrl(baseUrl: string): string {
	const trimmed = baseUrl.replace(/\/+$/, "");
	return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

/** A preset's pi-ai definition (plain JSON): an openai-completions model at the router's base. */
function definitionOf(model: RouterModel, base: string): JsonValue {
	const id = model.id!;
	const modalities = model.architecture?.input_modalities ?? [];
	return {
		id,
		name: id,
		api: "openai-completions",
		provider: ROUTER_PROVIDER,
		baseUrl: base,
		reasoning: false,
		input: ["text", ...(modalities.includes("image") ? ["image"] : [])],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow:
			typeof model.context_length === "number" && model.context_length > 0 ? model.context_length : DEFAULT_CONTEXT,
		maxTokens: 8192,
	};
}

/** The router's `/v1/models` now, as a listing; throws when the router can't be read. */
async function fetchListing(baseUrl: string, signal: AbortSignal): Promise<Listing> {
	const base = normalizeBaseUrl(baseUrl);
	const url = `${base}/models`;
	const deadline = AbortSignal.timeout(POLL_TIMEOUT_MS);
	const response = await fetch(url, { signal: AbortSignal.any([signal, deadline]) });
	if (!response.ok) throw new Error(`the router answered ${response.status} to ${url}`);
	const payload = (await response.json()) as { data?: unknown };
	if (!Array.isArray(payload.data)) throw new Error(`the router's /v1/models did not return a data list`);
	const models = (payload.data as RouterModel[]).filter((model) => typeof model?.id === "string");
	const loaded = models.filter((model) => model.status?.value === "loaded");
	const firstLoaded = loaded[0]?.id;
	const loadedIds = new Set(loaded.map((model) => model.id));
	const infos: ModelInfo[] = models.map((model) => ({
		model: model.id as ModelId,
		// The marker says what a session set to an unloaded model runs on (the worker retries with the first loaded).
		name: loadedIds.has(model.id!)
			? model.id!
			: firstLoaded
				? `${model.id} (not loaded — runs as ${firstLoaded})`
				: `${model.id} (not loaded — no model loaded)`,
		reasoning: false,
		contextWindow:
			typeof model.context_length === "number" && model.context_length > 0 ? model.context_length : DEFAULT_CONTEXT,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	}));
	const definitions = new Map<string, JsonValue>(models.map((model) => [model.id!, definitionOf(model, base)]));
	return { kind: "listed", infos, definitions, refreshedAt: { kind: "refreshed", at: epochOf(Date.now()) } };
}

export default defineFacet((host, self) => {
	host.serve(ConnectionStore, (_params, object) => {
		const table = object.table(Connections);
		return {
			put: ({ thing, baseUrl, apiKey }, ctx) =>
				object.tx(async (tx) => {
					tx.put(table, { thing, baseUrl, apiKey });
					return null;
				}, ctx),
			get: ({ thing }, ctx) =>
				object.tx(async (tx) => {
					const row = await tx.get(table, { thing });
					if (row === undefined) throw new Error(`llamacpp-router: no connection for the router ${thing}`);
					return row;
				}, ctx),
			remove: ({ thing }, ctx) =>
				object.tx(async (tx) => {
					tx.delete(table, { thing });
					return null;
				}, ctx),
		};
	});
	host.serve(RouterState, ({ thing }, object) => {
		const store = object.get(ConnectionStore, {});
		const listing = object.writable<Listing>(NO_LISTING);
		// Polls, one at a time, in the order asked (a Refresh beside the loop's).
		let line: Promise<void> = Promise.resolve();
		const check = (ctx: Context): Promise<void> => {
			const run = line.then(async () => {
				try {
					const row = await store.get({ thing }, ctx);
					listing.set(await fetchListing(row.baseUrl, ctx.abortSignal ?? new AbortController().signal));
				} catch (error) {
					if (ctx.abortSignal?.aborted) return;
					// Keep the last list; the first failure with none yet says why.
					if (listing.value.kind === "none") {
						listing.set({
							kind: "failed",
							catalog: {
								kind: "failed",
								message: messages.message("modelsUnlisted"),
								details: error instanceof Error ? error.message : String(error),
							},
						});
					}
				}
			});
			line = run.catch(() => {});
			return run;
		};
		object.onLive(async (ctx) => {
			await check(ctx);
			for (;;) {
				await sleep(POLL_MS, ctx).catch(() => {});
				if (ctx.abortSignal?.aborted) return;
				await check(ctx);
			}
		});
		return {
			rows: modelRows(
				object,
				object.derive([listing], ([value]) => (value.kind === "listed" ? value.infos : [])),
			),
			catalog: object.derive([listing], ([value]) => (value.kind === "failed" ? value.catalog : LISTED)),
			refreshedAt: object.derive([listing], ([value]) =>
				value.kind === "listed" ? value.refreshedAt : NOT_REFRESHED,
			),
			definition: async ({ model }) =>
				listing.value.kind === "listed" ? (listing.value.definitions.get(model) ?? null) : null,
			refresh: async (_args, ctx) => {
				await check(ctx);
				return null;
			},
		};
	});
	thingServer(host, RouterKind, {
		values: [PromptCacheValue],
		implement: ({ thing, self: object }) => {
			const state = object.get(RouterState, { thing });
			const promptCache = PromptCacheValue.at(object, thing);
			return {
				info: object.derive([state.catalog], ([catalog]) => ({
					providerType: ROUTER_PROVIDER,
					providerName: "llama.cpp router",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog,
				})),
				// Read whole: a model list shows every model of its provider.
				models: object.list("models", state.rows).value,
				authorize: async (_args, ctx) => {
					const row = await (await ctx.get(ConnectionStore, {})).get({ thing }, ctx);
					return { auth: { apiKey: row.apiKey || undefined } };
				},
				signInAgain: async () => {
					throw invalid("args", "llamacpp-router: a local router takes any key; there is nothing to sign in to");
				},
				modelsRefreshedAt: state.refreshedAt,
				refreshModels: (_args, ctx) => state.refresh({}, ctx),
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(ConnectionStore, {})).put(
				{ thing, baseUrl: normalizeBaseUrl(input.baseUrl), apiKey: input.apiKey ?? "" },
				ctx,
			);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(ConnectionStore, {})).remove({ thing }, ctx);
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: RouterKind.name,
			definition: async (provider, model, ctx) => {
				// The member's `unknown()` schema is the definition's JSON: trust it as such.
				const answer = await (await ctx.get(RouterState, { thing: provider })).definition({ model }, ctx);
				return (answer ?? undefined) as JsonValue | undefined;
			},
		},
	]);
});
