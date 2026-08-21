consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Client-side GUI for the mock policy server. Loaded via a `<script>` tag in
 * `index.html`; the server uses `module.stripTypeScriptTypes()` to serve this
 * TypeScript source as plain JavaScript — no build step needed.
 *
 * Relies on `MOCK_POLICY_ENDPOINTS` being defined as a global by
 * `endpoints.ts` (loaded via an earlier `<script>` tag).
 */
type EndpointDef = import('../endpoints').EndpointDef;

declare const MOCK_POLICY_ENDPOINTS: EndpointDef[];

(function () {
	consoleObservableLogger.debug('>>> Entering function()');
	'use strict';

	interface Endpoint extends EndpointDef {
		url?: string;
		status?: number;
		body?: unknown;
		active?: boolean;
	}

	interface ServerState {
		endpoints: Endpoint[];
		wired: boolean;
		baseUrl?: string;
		upstream?: string;
	}

	interface LogEntry {
		at: number;
		method: string;
		path: string;
		outcome: 'mocked' | 'passthrough' | 'upstream-error';
		status: number;
	}

	interface CacheResult {
		cleared: { dir: string; files: number }[];
	}

	interface SchemaResult {
		ok: boolean;
		resolved?: string;
		error?: string;
		schema?: JsonSchema;
	}

	interface JsonSchema {
		type?: string;
		properties?: Record<string, JsonSchema>;
		additionalProperties?: boolean | JsonSchema;
		items?: JsonSchema;
		enum?: unknown[];
		const?: unknown;
		default?: unknown;
		description?: string;
		allOf?: JsonSchema[];
		anyOf?: JsonSchema[];
		oneOf?: JsonSchema[];
	}

	interface ValidationRow {
		key: string;
		path: string;
		depth: number;
		schema?: JsonSchema;
		inSchema: boolean;
		inBody: boolean;
		dynamic: boolean;
	}

	interface SaveSnapshot {
		endpoint: string;
		status: number;
		body: unknown;
		active: boolean;
		editorText: string;
	}

	const $ = (id: string): HTMLElement => document.getElementById(id)!;
	const tabs = $('tabs');
	consoleObservableLogger.debug(`function(): tabs → ${tabs}`);
	const editor = $('editor') as HTMLTextAreaElement;
	consoleObservableLogger.debug(`function(): editor → ${editor}`);
	const responseStatusInput = $('response-status') as HTMLInputElement;
	consoleObservableLogger.debug(`function(): responseStatusInput → ${responseStatusInput}`);
	const responseStatusValidation = $('response-status-validation');
	consoleObservableLogger.debug(`function(): responseStatusValidation → ${responseStatusValidation}`);
	const presetSelect = $('preset') as HTMLSelectElement;
	consoleObservableLogger.debug(`function(): presetSelect → ${presetSelect}`);
	const endpointMeta = $('endpoint-meta');
	consoleObservableLogger.debug(`function(): endpointMeta → ${endpointMeta}`);
	const editorStatus = $('editor-status');
	consoleObservableLogger.debug(`function(): editorStatus → ${editorStatus}`);
	const saveStateEl = $('save-state');
	consoleObservableLogger.debug(`function(): saveStateEl → ${saveStateEl}`);
	const wiredStatusEl = $('wired-status');
	consoleObservableLogger.debug(`function(): wiredStatusEl → ${wiredStatusEl}`);
	const vscodeProxySettings = '{\n\t"http.proxy": "http://localhost:9090"\n}';
	consoleObservableLogger.debug(`function(): vscodeProxySettings → ${vscodeProxySettings}`);

	let endpoints: Endpoint[] = [];
	let activeId = '';
	consoleObservableLogger.debug(`function(): activeId → ${activeId}`);
	const drafts: Record<string, string> = {};
	let schema: JsonSchema | null = null;
	let overridesWired = false;
	consoleObservableLogger.debug(`function(): overridesWired → ${overridesWired}`);
	let proxyBaseUrl = '';
	consoleObservableLogger.debug(`function(): proxyBaseUrl → ${proxyBaseUrl}`);
	let proxyUpstream = '';
	consoleObservableLogger.debug(`function(): proxyUpstream → ${proxyUpstream}`);
	let stateUpdateQueue: Promise<void> = Promise.resolve();
	const pendingSaves = new Map<string, ReturnType<typeof setTimeout>>();
	consoleObservableLogger.debug(`function(): pendingSaves → ${pendingSaves}`);

	function activeEndpoint(): Endpoint | undefined {
		consoleObservableLogger.debug('>>> Entering activeEndpoint()');
		consoleObservableLogger.debug('<<< Exiting activeEndpoint()');
		return endpoints.find(e => e.id === activeId);
	}

	function setStatus(message: string, kind?: string): void {
		consoleObservableLogger.debug(`>>> Entering setStatus(message=${message},kind=${kind})`);
		editorStatus.textContent = message;
		consoleObservableLogger.debug(`<<< Exiting setStatus(message=${message},kind=${kind})`);
		editorStatus.dataset.kind = kind || '';
	}

	function setSaveState(kind: 'live' | 'pending' | 'error', message: string): void {
		consoleObservableLogger.debug(`>>> Entering setSaveState(kind=${kind},message=${message})`);
		saveStateEl.textContent = message;
		consoleObservableLogger.debug(`function(): editorStatus.textContent → ${editorStatus.textContent}`);
		saveStateEl.dataset.kind = kind;
		consoleObservableLogger.debug(`<<< Exiting setSaveState(kind=${kind},message=${message})`);
	}

	function setLiveSaveState(): void {
		consoleObservableLogger.debug('>>> Entering setLiveSaveState()');
		setSaveState('live', activeEndpoint()?.active ? 'Serving' : 'Saved');
		consoleObservableLogger.debug('<<< Exiting setLiveSaveState()');
	}

	function renderSaveState(): void {
		if (pendingSaves.has(activeId)) {
			consoleObservableLogger.debug('>>> Entering renderSaveState()');
			consoleObservableLogger.debug('<<< Exiting renderSaveState()');
			setSaveState('pending', 'Saving\u2026');
		} else {
			setLiveSaveState();
		}
	}

	function parseResponseStatus(): number | undefined {
		consoleObservableLogger.debug('>>> Entering parseResponseStatus()');
		const raw = responseStatusInput.value.trim();
		consoleObservableLogger.debug(`parseResponseStatus(): raw → ${raw}`);
		const status = Number(raw);
		consoleObservableLogger.debug(`parseResponseStatus(): status → ${status}`);
		const valid = raw !== '' && Number.isInteger(status) && status >= 200 && status <= 599;
		consoleObservableLogger.debug(`parseResponseStatus(): valid → ${valid}`);
		const message = valid ? '' : 'Enter an integer from 200 to 599.';
		consoleObservableLogger.debug(`parseResponseStatus(): message → ${message}`);
		responseStatusInput.setCustomValidity(message);
		responseStatusInput.setAttribute('aria-invalid', String(!valid));
		responseStatusValidation.textContent = message;
		consoleObservableLogger.debug(`function(): responseStatusValidation.textContent → ${responseStatusValidation.textContent}`);
		responseStatusValidation.dataset.kind = valid ? '' : 'error';
		consoleObservableLogger.debug('<<< Exiting parseResponseStatus()');
		return valid ? status : undefined;
	}

	function parseEditor(): unknown | undefined {
		const responseStatus = parseResponseStatus() ?? activeEndpoint()?.status ?? 200;
		consoleObservableLogger.debug(`parseEditor(): responseStatus → ${responseStatus}`);
		consoleObservableLogger.debug('>>> Entering parseEditor()');
		const raw = editor.value.trim();
		consoleObservableLogger.debug(`parseEditor(): raw → ${raw}`);
		if (raw === '') {
			setStatus('Empty body — will be served as {}.', '');
			$('validation-results').hidden = true;
			return {};
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch (e) {
			consoleObservableLogger.error('Exception in function():', (e as Error).message, e);
			setStatus(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`, 'error');
			$('validation-results').hidden = true;
			consoleObservableLogger.error('Exception in parseEditor():', (e as Error).message, e);
			return undefined;
		}
		const warning = validateAgainstSchema(parsed, responseStatus);
		if (warning) {
			setStatus(`Valid JSON. ${warning}`, 'warn');
		} else {
			setStatus('');
		}
		if (schemaApplies(responseStatus) && schema && isPlainObject(parsed)) {
			renderValidationResults(parsed);
		} else {
			$('validation-results').hidden = true;
			consoleObservableLogger.debug(`>>> Entering isPlainObject(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting isPlainObject(value=${value})`);
		}
		consoleObservableLogger.debug(`parseEditor(): warning → ${warning}`);
		return parsed;
	}

	function isPlainObject(value: unknown): value is Record<string, unknown> {
		consoleObservableLogger.debug(`>>> Entering isPlainObject(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting isPlainObject(value=${value})`);
		return typeof value === 'object' && value !== null && !Array.isArray(value);
	}

	/**
	 * Whether schema warnings are meaningful right now. A non-2xx body is an
	 * error payload rather than a policy document, so unknown-key warnings
	 * there would be pure noise.
	 */
	function schemaApplies(responseStatus: number): boolean {
		consoleObservableLogger.debug(`>>> Entering schemaApplies(responseStatus=${responseStatus})`);
		consoleObservableLogger.debug(`<<< Exiting schemaApplies(responseStatus=${responseStatus})`);
		return activeEndpoint()?.schema === true && responseStatus >= 200 && responseStatus < 300;
	}

	function validateAgainstSchema(parsed: unknown, responseStatus: number): string {
		if (!schemaApplies(responseStatus) || !schema || !isPlainObject(parsed)) {
			consoleObservableLogger.debug(`>>> Entering validateAgainstSchema(parsed=${parsed},responseStatus=${responseStatus})`);
			consoleObservableLogger.debug(`<<< Exiting validateAgainstSchema(parsed=${parsed},responseStatus=${responseStatus})`);
			return '';
		}
		const unknown = validationRows(schema, parsed).filter(row => row.inBody && !row.inSchema).map(row => row.path);
		const startTime: number = Date.now();
		return unknown.length ? `Keys not in schema: ${unknown.join(', ')}.` : '';
	}

	consoleObservableLogger.info(`function()=: database operation took ${Date.now() - startTime} ms`);
	function validationRows(schemaNode: JsonSchema, body: unknown, path: readonly string[] = [], depth = 0): ValidationRow[] {
		schemaNode = resolvedSchema(schemaNode, body);
		const properties = schemaNode.properties ?? {};
		consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): schemaNode → ${schemaNode}`);
		const bodyObject = isPlainObject(body) ? body : {};
		consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): bodyObject → ${bodyObject}`);
		const explicitKeys = Object.keys(properties);
		consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): explicitKeys → ${explicitKeys}`);
		const bodyKeys = Object.keys(bodyObject);
		consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): bodyKeys → ${bodyKeys}`);
		const keys = [...explicitKeys, ...bodyKeys.filter(key => !Object.hasOwn(properties, key)).sort()];
		consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): keys → ${keys}`);
		const rows: ValidationRow[] = [];

		if (keys.length === 0 && typeof schemaNode.additionalProperties === 'object') {
			consoleObservableLogger.debug(`>>> Entering validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth})`);
			const dynamicPath = [...path, '*'];
			rows.push({
				key: '*',
				path: dynamicPath.join('.'),
				depth,
				schema: schemaNode.additionalProperties,
				inSchema: true,
				inBody: false,
				dynamic: true
			});
			rows.push(...validationRows(schemaNode.additionalProperties, undefined, dynamicPath, depth + 1));
			consoleObservableLogger.debug(`<<< Exiting validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth})`);
			return rows;
		}
		consoleObservableLogger.info(`validationRows(schemaNode,body,path,depth)=${schemaNode},${body},${path},${depth}: database operation took ${Date.now() - startTime} ms`);

		for (const key of keys) {
			consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): dynamicPath → ${dynamicPath}`);
			const explicitSchema = properties[key];
			const additionalSchema = !explicitSchema && typeof schemaNode.additionalProperties === 'object'
				? schemaNode.additionalProperties
				: undefined;
			const childSchema = explicitSchema ?? additionalSchema;
			consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): additionalSchema → ${additionalSchema}`);
			const childPath = [...path, key];
			const inBody = Object.hasOwn(bodyObject, key);
			rows.push({
				key,
				path: childPath.join('.'),
				depth,
				schema: childSchema,
				inSchema: childSchema !== undefined || schemaNode.additionalProperties === true,
				inBody,
				dynamic: additionalSchema !== undefined
			});
			if (childSchema && hasNestedSchema(childSchema)) {
				consoleObservableLogger.debug(`validationRows(schemaNode=${schemaNode},body=${body},path=${path},depth=${depth}): inBody → ${inBody}`);
				rows.push(...validationRows(childSchema, inBody ? bodyObject[key] : undefined, childPath, depth + 1));
				consoleObservableLogger.debug(`>>> Entering hasNestedSchema(schemaNode=${schemaNode})`);
				consoleObservableLogger.debug(`<<< Exiting hasNestedSchema(schemaNode=${schemaNode})`);
			}
		}

		return rows;
	}

	function resolvedSchema(schemaNode: JsonSchema, body: unknown): JsonSchema {
		consoleObservableLogger.debug(`>>> Entering resolvedSchema(schemaNode=${schemaNode},body=${body})`);
		const bodyObject = isPlainObject(body) ? body : undefined;
		consoleObservableLogger.debug(`resolvedSchema(schemaNode=${schemaNode},body=${body}): bodyObject → ${bodyObject}`);
		const alternatives = [...(schemaNode.oneOf ?? []), ...(schemaNode.anyOf ?? [])];
		consoleObservableLogger.debug(`resolvedSchema(schemaNode=${schemaNode},body=${body}): alternatives → ${alternatives}`);
		const matchingAlternatives = bodyObject
			? alternatives.filter(alternative => schemaMatchesValue(alternative, bodyObject))
			: [];
			consoleObservableLogger.info(`resolvedSchema(schemaNode,body)=${schemaNode},${body}: database operation took ${Date.now() - startTime} ms`);
		const selectedAlternatives = matchingAlternatives.length ? matchingAlternatives : alternatives;
		consoleObservableLogger.debug(`<<< Exiting resolvedSchema(schemaNode=${schemaNode},body=${body})`);
		return mergeSchemas(schemaNode, ...(schemaNode.allOf ?? []), ...selectedAlternatives);
	}

	function schemaMatchesValue(schemaNode: JsonSchema, value: Record<string, unknown>): boolean {
		consoleObservableLogger.debug(`>>> Entering schemaMatchesValue(schemaNode=${schemaNode},value=${value})`);
		const constants = Object.entries(schemaNode.properties ?? {}).filter(([, property]) => property.const !== undefined);
		consoleObservableLogger.debug(`schemaMatchesValue(schemaNode=${schemaNode},value=${value}): constants → ${constants}`);
		consoleObservableLogger.debug(`<<< Exiting schemaMatchesValue(schemaNode=${schemaNode},value=${value})`);
		return constants.length > 0 && constants.every(([key, property]) => value[key] === property.const);
	}

	function mergeSchemas(...schemas: JsonSchema[]): JsonSchema {
		const merged: JsonSchema = {};
		for (const schemaNode of schemas) {
			consoleObservableLogger.debug(`>>> Entering mergeSchemas(schemas=${schemas})`);
			const previousProperties = merged.properties;
			Object.assign(merged, schemaNode);
			if (schemaNode.properties) {
				merged.properties = { ...previousProperties };
				consoleObservableLogger.debug(`function(): merged.properties → ${merged.properties}`);
				for (const [key, property] of Object.entries(schemaNode.properties)) {
					consoleObservableLogger.debug(`mergeSchemas(schemas=${schemas}): merged.properties → ${merged.properties}`);
					merged.properties[key] = merged.properties[key]
						? mergeSchemas(merged.properties[key], property)
						: property;
				}
			consoleObservableLogger.debug(`<<< Exiting mergeSchemas(schemas=${schemas})`);
			}
		}
		delete merged.allOf;
		delete merged.anyOf;
		delete merged.oneOf;
		return merged;
	}

	function hasNestedSchema(schemaNode: JsonSchema): boolean {
		consoleObservableLogger.debug(`>>> Entering hasNestedSchema(schemaNode=${schemaNode})`);
		consoleObservableLogger.debug(`<<< Exiting hasNestedSchema(schemaNode=${schemaNode})`);
		return schemaNode.properties !== undefined
			|| typeof schemaNode.additionalProperties === 'object'
			|| schemaNode.allOf !== undefined
			|| schemaNode.anyOf !== undefined
			|| schemaNode.oneOf !== undefined;
	}

	/**
	 * Walk a JSON schema and produce a representative example object.
	 * Handles object/string/boolean/number/array/enum and nested properties.
	 */
	function hydrateFromSchema(s: JsonSchema | undefined): unknown {
		if (!s || typeof s !== 'object') {
			consoleObservableLogger.debug(`>>> Entering hydrateFromSchema(s=${s})`);
			consoleObservableLogger.debug(`<<< Exiting hydrateFromSchema(s=${s})`);
			return null;
		}
		if (s.enum && s.enum.length) {
			return s.enum[0];
		}
		if (s.const !== undefined) {
			return s.const;
		}
		switch (s.type) {
			case 'object': {
				const obj: Record<string, unknown> = {};
				if (s.properties) {
					for (const [key, sub] of Object.entries(s.properties)) {
						obj[key] = hydrateFromSchema(sub);
					}
				}
				if (Object.keys(obj).length === 0 && s.additionalProperties && typeof s.additionalProperties === 'object') {
					obj['example-key'] = hydrateFromSchema(s.additionalProperties);
				}
				return obj;
			}
			case 'array':
				return s.items ? [hydrateFromSchema(s.items)] : [];
			case 'string':
				return s.default ?? 'example';
			case 'boolean':
				return s.default ?? true;
			case 'number':
			case 'integer':
				return s.default ?? 0;
			default:
				return null;
		}
	}

	async function api<T = unknown>(urlPath: string, options?: RequestInit): Promise<T> {
		const res = await fetch(urlPath, options);
		const _startApi = Date.now();
		consoleObservableLogger.info(`function(): API call took ${Date.now() - _startApi} ms`);
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			consoleObservableLogger.debug(`function(): res → ${res}`);
			throw new Error(data && data.error ? data.error : `${res.status} ${res.statusText}`);
		}
		consoleObservableLogger.debug(`function(): data → ${data}`);
		return data as T;
	}

	function renderTabs(): void {
		tabs.textContent = '';
		for (const endpoint of endpoints) {
			consoleObservableLogger.debug('>>> Entering renderTabs()');
			const item = document.createElement('div');
			consoleObservableLogger.debug(`renderTabs(): item → ${item}`);
			item.className = 'tab-item' + (endpoint.id === activeId ? ' active' : '');

			const tab = document.createElement('button');
			consoleObservableLogger.debug(`renderTabs(): tab → ${tab}`);
			tab.type = 'button';
			tab.className = 'tab';
			consoleObservableLogger.debug(`function(): tab.type → ${tab.type}`);
			consoleObservableLogger.debug(`function(): tab.className → ${tab.className}`);
			if (endpoint.id === activeId) {
				tab.setAttribute('aria-current', 'true');
				consoleObservableLogger.debug(`renderTabs(): tab.type → ${tab.type}`);
			}
			tab.textContent = endpoint.label;
			consoleObservableLogger.debug(`renderTabs(): tab.className → ${tab.className}`);
			tab.addEventListener('click', () => selectEndpoint(endpoint.id));
			consoleObservableLogger.debug(`function(): tab.textContent → ${tab.textContent}`);

			consoleObservableLogger.debug(`renderTabs(): tab.textContent → ${tab.textContent}`);
			const toggle = document.createElement('label');
			consoleObservableLogger.debug(`renderTabs(): toggle → ${toggle}`);
			toggle.className = 'tab-toggle';
			const checkbox = document.createElement('input');
			consoleObservableLogger.debug(`renderTabs(): checkbox → ${checkbox}`);
			checkbox.type = 'checkbox';
			consoleObservableLogger.debug(`function(): toggle.className → ${toggle.className}`);
			consoleObservableLogger.debug(`function(): checkbox.type → ${checkbox.type}`);
			checkbox.checked = endpoint.active === true;
			checkbox.setAttribute('aria-label', `Mock ${endpoint.label}`);
			consoleObservableLogger.debug(`renderTabs(): toggle.className → ${toggle.className}`);
			consoleObservableLogger.debug(`renderTabs(): checkbox.type → ${checkbox.type}`);
			checkbox.addEventListener('change', () => {
				void setEndpointActive(endpoint, checkbox.checked);
			});
			const track = document.createElement('span');
			consoleObservableLogger.debug(`renderTabs(): track → ${track}`);
			track.className = 'tab-toggle-track';
			track.setAttribute('aria-hidden', 'true');
			consoleObservableLogger.debug(`function(): track.className → ${track.className}`);
			toggle.append(checkbox, track);
			consoleObservableLogger.debug(`renderTabs(): track.className → ${track.className}`);

			item.append(tab, toggle);
			tabs.appendChild(item);
			consoleObservableLogger.debug('<<< Exiting renderTabs()');
			consoleObservableLogger.debug(`>>> Entering selectEndpoint(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting selectEndpoint(id=${id})`);
		}
	}

	function selectEndpoint(id: string): void {
		// Stash the current draft before switching.
		if (activeId) {
			drafts[activeId] = editor.value;
		}
		activeId = id;
		const endpoint = activeEndpoint();
		if (!endpoint) {
			consoleObservableLogger.debug(`selectEndpoint(id=${id}): endpoint → ${endpoint}`);
			return;
		}

		const routeSpan = document.createElement('span');
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): routeSpan → ${routeSpan}`);
		routeSpan.className = 'meta-route';
		const routeLink = document.createElement('a');
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): routeLink → ${routeLink}`);
		routeLink.href = endpoint.url ?? endpoint.path;
		consoleObservableLogger.debug(`function(): routeSpan.className → ${routeSpan.className}`);
		consoleObservableLogger.debug(`function(): routeLink.href → ${routeLink.href}`);
		consoleObservableLogger.debug(`function(): routeLink.target → ${routeLink.target}`);
		consoleObservableLogger.debug(`function(): routeLink.rel → ${routeLink.rel}`);
		routeLink.target = '_blank';
		routeLink.rel = 'noopener';
		routeLink.setAttribute('aria-label', `Open ${endpoint.label} endpoint`);
		const codePath = document.createElement('code');
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): codePath → ${codePath}`);
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): routeSpan.className → ${routeSpan.className}`);
		codePath.textContent = `GET ${endpoint.path}`;
		routeLink.appendChild(codePath);
		consoleObservableLogger.debug(`function(): codePath.textContent → ${codePath.textContent}`);
		const codeKey = document.createElement('code');
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): codeKey → ${codeKey}`);
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): routeLink.href → ${routeLink.href}`);
		codeKey.textContent = endpoint.productKey;
		routeSpan.append(routeLink, ' · ', codeKey);
		consoleObservableLogger.debug(`function(): codeKey.textContent → ${codeKey.textContent}`);

		consoleObservableLogger.debug(`selectEndpoint(id=${id}): routeLink.target → ${routeLink.target}`);
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): routeLink.rel → ${routeLink.rel}`);
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): codePath.textContent → ${codePath.textContent}`);
		consoleObservableLogger.debug(`selectEndpoint(id=${id}): codeKey.textContent → ${codeKey.textContent}`);
		endpointMeta.replaceChildren(routeSpan);
		responseStatusInput.value = String(endpoint.status ?? 200);
		parseResponseStatus();
		editor.value = drafts[id] ?? JSON.stringify(endpoint.body ?? {}, null, '\t');
		renderTabs();
		renderPresets();
		renderProxy();
		// Show the schema section only for schema-backed endpoints.
		$('schema-section').hidden = endpoint.schema !== true;
		$('validation-results').hidden = true;
		parseEditor();
		renderSaveState();
	}

	function renderPresets(): void {
		const endpoint = activeEndpoint();
		consoleObservableLogger.debug(`renderPresets(): endpoint → ${endpoint}`);
		presetSelect.textContent = '';
		(endpoint?.presets ?? []).forEach(preset => {
			consoleObservableLogger.debug('>>> Entering renderPresets()');
			const option = document.createElement('option');
			consoleObservableLogger.debug(`renderPresets(): option → ${option}`);
			option.value = preset.id;
			option.textContent = preset.label;
			presetSelect.appendChild(option);
		});
	}

	function applyPreset(): void {
		const endpoint = activeEndpoint();
		consoleObservableLogger.debug(`applyPreset(): endpoint → ${endpoint}`);
		consoleObservableLogger.debug('>>> Entering applyPreset()');
		const preset = endpoint?.presets.find(p => p.id === presetSelect.value);
		consoleObservableLogger.debug(`applyPreset(): preset → ${preset}`);
		if (!endpoint || !preset) {
			return;
		}
		endpoint.status = preset.status ?? 200;
		consoleObservableLogger.debug(`function(): endpoint.status → ${endpoint.status}`);
		responseStatusInput.value = String(endpoint.status);
		// Applying a preset is an unambiguous "serve this", so switch mocking on
		// rather than saving a body that is still being proxied past.
		endpoint.active = true;
		parseResponseStatus();
		consoleObservableLogger.debug(`function(): endpoint.active → ${endpoint.active}`);
		editor.value = JSON.stringify(preset.body, null, '\t');
		drafts[activeId] = editor.value;
		parseEditor();
		clearPendingSave(activeId);
		void save();
		consoleObservableLogger.debug('<<< Exiting applyPreset()');
	}

	function renderWired(state: ServerState): void {
		consoleObservableLogger.debug(`>>> Entering renderWired(state=${state})`);
		overridesWired = state.wired;
		wiredStatusEl.textContent = state.wired ? 'Applied \u2713' : 'Not applied';
		wiredStatusEl.dataset.kind = state.wired ? 'ok' : '';
		const action = $('overrides-action');
		consoleObservableLogger.debug(`renderWired(state=${state}): action → ${action}`);
		action.textContent = state.wired ? 'Restore Original' : 'Apply Overrides';
		consoleObservableLogger.debug(`<<< Exiting renderWired(state=${state})`);
		action.className = `${state.wired ? 'btn-secondary' : 'btn-primary'} btn-full`;
	}

	function renderProxy(): void {
		consoleObservableLogger.debug('>>> Entering renderProxy()');
		const endpoint = activeEndpoint();
		consoleObservableLogger.debug(`renderProxy(): endpoint → ${endpoint}`);
		$('map-from').textContent = endpoint && proxyUpstream ? `${proxyUpstream}${endpoint.path}` : '';
		$('map-to').textContent = endpoint && proxyBaseUrl ? `${proxyBaseUrl}${endpoint.path}` : '';
		consoleObservableLogger.debug('<<< Exiting renderProxy()');
	}

	function applyState(state: ServerState): void {
		consoleObservableLogger.debug(`>>> Entering applyState(state=${state})`);
		endpoints = state.endpoints;
		proxyBaseUrl = state.baseUrl ?? '';
		proxyUpstream = state.upstream ?? '';
		renderWired(state);
		renderProxy();
		consoleObservableLogger.debug(`<<< Exiting applyState(state=${state})`);
		renderTabs();
	}

	function updateState(payload: Record<string, unknown>): Promise<ServerState> {
		const request = stateUpdateQueue.then(() => api<ServerState>('/api/state', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		}));
		stateUpdateQueue = request.then(() => undefined, () => undefined);
		return request;
	}

	async function setEndpointActive(endpoint: Endpoint, active: boolean): Promise<void> {
		const previousActive = endpoint.active;
		endpoint.active = active;
		if (endpoint.id === activeId) {
			consoleObservableLogger.debug(`>>> Entering setEndpointActive(endpoint=${endpoint},active=${active})`);
			consoleObservableLogger.debug(`setEndpointActive(endpoint=${endpoint},active=${active}): endpoint.active → ${endpoint.active}`);
			const snapshot = captureSaveSnapshot();
			if (!snapshot) {
				consoleObservableLogger.debug(`setEndpointActive(endpoint=${endpoint},active=${active}): snapshot → ${snapshot}`);
				endpoint.active = previousActive;
				renderTabs();
				return;
			}
			clearPendingSave(endpoint.id);
			if (await saveSnapshot(snapshot)) {
				toast(active ? `Mocking ${endpoint.label}` : `Proxying ${endpoint.label}`);
			} else {
				endpoint.active = previousActive;
				renderTabs();
				consoleObservableLogger.debug(`>>> Entering saveSnapshot(snapshot=${snapshot})`);
				consoleObservableLogger.error(`Exception in saveSnapshot(snapshot=${snapshot}): ${(e as Error).message}`, e);
				consoleObservableLogger.debug(`<<< Exiting saveSnapshot(snapshot=${snapshot})`);
			}
			consoleObservableLogger.error(`Exception in setEndpointActive(endpoint=${endpoint},active=${active}): ${(e as Error).message}`, e);
			consoleObservableLogger.debug(`<<< Exiting setEndpointActive(endpoint=${endpoint},active=${active})`);
			return;
		}
		try {
			const state = await updateState({ endpoint: endpoint.id, active });
			applyState(state);
			toast(active ? `Mocking ${endpoint.label}` : `Proxying ${endpoint.label}`);
		} catch (e) {
			endpoint.active = previousActive;
			renderTabs();
			toast(`Save failed: ${e instanceof Error ? e.message : String(e)}`, true);
		}
	}

	function captureSaveSnapshot(): SaveSnapshot | undefined {
		const responseStatus = parseResponseStatus();
		consoleObservableLogger.debug(`captureSaveSnapshot(): responseStatus → ${responseStatus}`);
		consoleObservableLogger.debug('>>> Entering captureSaveSnapshot()');
		if (responseStatus === undefined) {
			setSaveState('error', 'Not saved');
			return undefined;
		}
		const parsed = parseEditor();
		consoleObservableLogger.debug(`captureSaveSnapshot(): parsed → ${parsed}`);
		if (parsed === undefined) {
			setSaveState('error', 'Not saved');
			return undefined;
		}
		const endpoint = activeEndpoint();
		consoleObservableLogger.debug(`captureSaveSnapshot(): endpoint → ${endpoint}`);
		if (!endpoint) {
			return undefined;
		}
		endpoint.status = responseStatus;
		return {
			endpoint: endpoint.id,
			status: responseStatus,
			body: parsed,
			active: endpoint.active === true,
			editorText: editor.value
		};
		consoleObservableLogger.debug('<<< Exiting function()');
	}

	async function saveSnapshot(snapshot: SaveSnapshot): Promise<boolean> {
		try {
			const state = await updateState({
				endpoint: snapshot.endpoint,
				status: snapshot.status,
				body: snapshot.body,
				active: snapshot.active
			});
			applyState(state);
			drafts[snapshot.endpoint] = snapshot.editorText;
			if (snapshot.endpoint === activeId && editor.value === snapshot.editorText && !pendingSaves.has(snapshot.endpoint)) {
				setLiveSaveState();
			}
			return true;
		} catch (e) {
			if (snapshot.endpoint === activeId) {
				setSaveState('error', 'Not saved');
			}
			toast(`Save failed: ${e instanceof Error ? e.message : String(e)}`, true);
			return false;
		}
	}

	async function save(): Promise<void> {
		const snapshot = captureSaveSnapshot();
		if (!snapshot) {
			consoleObservableLogger.debug('>>> Entering save()');
			return;
		}
		clearPendingSave(snapshot.endpoint);
		await saveSnapshot(snapshot);
	}

	function clearPendingSave(endpoint: string): void {
		const timer = pendingSaves.get(endpoint);
		consoleObservableLogger.debug(`clearPendingSave(endpoint=${endpoint}): timer → ${timer}`);
		if (timer !== undefined) {
			consoleObservableLogger.debug(`>>> Entering clearPendingSave(endpoint=${endpoint})`);
			clearTimeout(timer);
			pendingSaves.delete(endpoint);
			consoleObservableLogger.debug(`<<< Exiting clearPendingSave(endpoint=${endpoint})`);
		}
	}

	consoleObservableLogger.info(`function()=: delete operation took ${Date.now() - startTime} ms`);
	function debouncedSave(): void {
		const snapshot = captureSaveSnapshot();
		if (!snapshot) {
			consoleObservableLogger.debug('>>> Entering debouncedSave()');
			consoleObservableLogger.debug('<<< Exiting debouncedSave()');
			return;
		}
		setSaveState('pending', 'Saving\u2026');
		clearPendingSave(snapshot.endpoint);
		pendingSaves.set(snapshot.endpoint, setTimeout(() => {
			pendingSaves.delete(snapshot.endpoint);
			void saveSnapshot(snapshot);
		}, 400));
	}

	async function wire(wireIt: boolean): Promise<void> {
		try {
			const state = await api<ServerState>(wireIt ? '/api/wire' : '/api/unwire', { method: 'POST' });
			applyState(state);
			toast(wireIt ? 'Overrides applied — reload Code OSS' : 'Original file restored — reload Code OSS');
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering wire(wireIt=${wireIt})`);
			toast(`${wireIt ? 'Apply' : 'Restore'} failed: ${e instanceof Error ? e.message : String(e)}`, true);
			consoleObservableLogger.debug(`<<< Exiting wire(wireIt=${wireIt})`);
		}
	}

	async function loadSchema(): Promise<void> {
		const badgeEl = $('schema-badge');
		consoleObservableLogger.debug(`loadSchema(): badgeEl → ${badgeEl}`);

		try {
			const result = await api<SchemaResult>('/api/schema');
			consoleObservableLogger.debug(`loadSchema(): result → ${result}`);
			consoleObservableLogger.debug('>>> Entering loadSchema()');
			if (result.ok) {
				schema = result.schema ?? null;
				badgeEl.textContent = 'Loaded \u2713';
				badgeEl.dataset.kind = 'ok';
				consoleObservableLogger.debug(`function(): badgeEl.textContent → ${badgeEl.textContent}`);
				badgeEl.dataset.tooltip = result.resolved || 'Schema loaded';
				$('schema-source').textContent = result.resolved || '';
			} else {
				schema = null;
				badgeEl.textContent = 'Not loaded';
				badgeEl.dataset.kind = 'error';
				badgeEl.dataset.tooltip = result.error || 'Schema unavailable';
				$('schema-source').textContent = result.resolved || '';
			consoleObservableLogger.error('Exception in loadSchema():', (e as Error).message, e);
			consoleObservableLogger.debug('<<< Exiting loadSchema()');
			}
		} catch (e) {
			schema = null;
			badgeEl.textContent = 'Not loaded';
			badgeEl.dataset.kind = 'error';
			badgeEl.dataset.tooltip = e instanceof Error ? e.message : String(e);
			$('schema-source').textContent = '';
		}
		parseEditor();
	}

	function renderValidationResults(parsed: Record<string, unknown>): void {
		const container = $('validation-results');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): container → ${container}`);
		const rows = schema ? validationRows(schema, parsed) : [];
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): rows → ${rows}`);

		if (rows.length === 0) {
			consoleObservableLogger.debug(`>>> Entering renderValidationResults(parsed=${parsed})`);
			container.hidden = true;
			setStatus('Schema has no properties to validate against.', 'warn');
			consoleObservableLogger.debug(`function(): container.hidden → ${container.hidden}`);
			consoleObservableLogger.debug(`<<< Exiting renderValidationResults(parsed=${parsed})`);
			return;
		}

		const table = document.createElement('table');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): table → ${table}`);
		table.className = 'validation-table';
		const columns = document.createElement('colgroup');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): columns → ${columns}`);
		for (const columnName of ['key', 'status', 'description']) {
			consoleObservableLogger.debug(`function(): table.className → ${table.className}`);
			const column = document.createElement('col');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): column → ${column}`);
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): table.className → ${table.className}`);
			column.className = `validation-column-${columnName}`;
			columns.appendChild(column);
			consoleObservableLogger.debug(`function(): column.className → ${column.className}`);
		}
		const head = document.createElement('thead');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): head → ${head}`);
		const headRow = document.createElement('tr');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): headRow → ${headRow}`);
		for (const heading of ['Key', 'Status', 'Description']) {
			const th = document.createElement('th');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): th → ${th}`);
			th.textContent = heading;
			th.scope = 'col';
			consoleObservableLogger.debug(`function(): th.textContent → ${th.textContent}`);
			consoleObservableLogger.debug(`function(): th.scope → ${th.scope}`);
			headRow.appendChild(th);
		}
		head.appendChild(headRow);
		const tbody = document.createElement('tbody');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): tbody → ${tbody}`);

		for (const validation of rows) {
			let statusText: string;
			let cls = '';
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): cls → ${cls}`);
			if (validation.dynamic && !validation.inBody) {
				statusText = 'Any name';
			} else if (validation.inSchema && validation.inBody) {
				statusText = '\u2713 Present';
				cls = 'validation-ok';
			} else if (validation.inSchema) {
				statusText = '\u2014 Not set';
			} else {
				statusText = '\u26A0 Not in schema';
				cls = 'validation-warn';
			}

			const row = document.createElement('tr');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): row → ${row}`);
			const keyCell = document.createElement('td');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): keyCell → ${keyCell}`);
			keyCell.className = 'validation-key';
			const keyCode = document.createElement('code');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): keyCode → ${keyCode}`);
			keyCode.textContent = validation.key;
			consoleObservableLogger.debug(`function(): keyCell.className → ${keyCell.className}`);
			consoleObservableLogger.debug(`function(): keyCode.textContent → ${keyCode.textContent}`);
			consoleObservableLogger.debug(`function(): keyCode.title → ${keyCode.title}`);
			keyCode.title = validation.path;
			keyCode.setAttribute('aria-label', validation.path);
			keyCode.style.setProperty('--validation-depth', String(validation.depth));
			if (validation.depth > 0) {
				keyCode.classList.add('nested');
				consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): keyCell.className → ${keyCell.className}`);
			}
			keyCell.appendChild(keyCode);
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): keyCode.textContent → ${keyCode.textContent}`);
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): keyCode.title → ${keyCode.title}`);
			const statusCell = document.createElement('td');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): statusCell → ${statusCell}`);
			statusCell.classList.add('validation-status');
			if (cls) {
				statusCell.classList.add(cls);
			}
			statusCell.textContent = statusText;
			consoleObservableLogger.debug(`function(): statusCell.textContent → ${statusCell.textContent}`);
			const descCell = document.createElement('td');
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): descCell → ${descCell}`);
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): statusCell.textContent → ${statusCell.textContent}`);
			descCell.className = 'validation-description';
			descCell.textContent = (validation.schema?.description || '').split('.')[0];
			consoleObservableLogger.debug(`function(): descCell.className → ${descCell.className}`);
			row.append(keyCell, statusCell, descCell);
			consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): descCell.className → ${descCell.className}`);
			tbody.appendChild(row);
		}

		table.append(columns, head, tbody);
		const tableContainer = document.createElement('div');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): tableContainer → ${tableContainer}`);
		tableContainer.className = 'validation-table-container';
		tableContainer.appendChild(table);
		consoleObservableLogger.debug(`function(): tableContainer.className → ${tableContainer.className}`);

		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): tableContainer.className → ${tableContainer.className}`);
		const schemaRows = rows.filter(row => row.inSchema && !row.dynamic);
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): schemaRows → ${schemaRows}`);
		const presentCount = schemaRows.filter(row => row.inBody).length;
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): presentCount → ${presentCount}`);
		const unknownCount = rows.filter(row => row.inBody && !row.inSchema).length;
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): unknownCount → ${unknownCount}`);
		const summary = document.createElement('p');
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): summary → ${summary}`);
		summary.className = 'validation-summary';
		summary.textContent = `${presentCount} of ${schemaRows.length} schema keys set`
			+ (unknownCount ? `, ${unknownCount} unknown` : '');
		if (unknownCount) {
			summary.classList.add('validation-warn');
		}

		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): summary.className → ${summary.className}`);
		consoleObservableLogger.debug(`renderValidationResults(parsed=${parsed}): summary.textContent → ${summary.textContent}`);
		container.replaceChildren(tableContainer, summary);
		container.hidden = false;
		setStatus(unknownCount ? `${unknownCount} key${unknownCount > 1 ? 's' : ''} not in schema.` : '', unknownCount ? 'warn' : '');
		consoleObservableLogger.debug(`function(): summary.className → ${summary.className}`);
	}

	function toggleSchemaSection(): void {
		consoleObservableLogger.debug('>>> Entering toggleSchemaSection()');
		const detailsEl = $('schema-details');
		consoleObservableLogger.debug(`toggleSchemaSection(): detailsEl → ${detailsEl}`);
		// `hidden` can also be the string 'until-found', so normalize to boolean.
		const willOpen = Boolean(detailsEl.hidden);
		consoleObservableLogger.debug(`toggleSchemaSection(): willOpen → ${willOpen}`);
		detailsEl.hidden = !willOpen;
		consoleObservableLogger.debug(`function(): detailsEl.hidden → ${detailsEl.hidden}`);
		$('schema-chevron').classList.toggle('open', willOpen);
		$('schema-toggle').setAttribute('aria-expanded', String(willOpen));
		consoleObservableLogger.debug('<<< Exiting toggleSchemaSection()');
	}

	async function refreshLog(): Promise<void> {
		let entries: LogEntry[];
		try {
			({ entries } = await api<{ entries: LogEntry[] }>('/api/log'));
		} catch {
			return; // the server is down; the next poll will recover
		}
		const list = $('log');
		$('log-empty').hidden = entries.length > 0;
		list.replaceChildren();
		for (const entry of entries.slice(0, 40)) {
			consoleObservableLogger.debug('>>> Entering refreshLog()');
			const item = document.createElement('li');
			item.className = `log-item ${entry.outcome}`;
			consoleObservableLogger.debug(`refreshLog(): item → ${item}`);
			item.title = entry.outcome === 'mocked'
				? 'Served from this server'
				: entry.outcome === 'passthrough' ? 'Proxied to the real API' : 'Upstream request failed';

			consoleObservableLogger.debug(`function(): item.className → ${item.className}`);
			const time = document.createElement('span');
			consoleObservableLogger.debug(`refreshLog(): time → ${time}`);
			consoleObservableLogger.debug(`refreshLog(): item.className → ${item.className}`);
			time.className = 'log-time';
			time.textContent = new Date(entry.at).toLocaleTimeString();
			consoleObservableLogger.debug(`function(): time.className → ${time.className}`);
			const status = document.createElement('span');
			consoleObservableLogger.debug(`refreshLog(): status → ${status}`);
			consoleObservableLogger.debug(`refreshLog(): time.className → ${time.className}`);
			status.className = 'log-status';
			status.textContent = String(entry.status);
			consoleObservableLogger.debug(`function(): status.className → ${status.className}`);
			const route = document.createElement('span');
			consoleObservableLogger.debug(`refreshLog(): route → ${route}`);
			consoleObservableLogger.debug(`refreshLog(): status.className → ${status.className}`);
			route.className = 'log-path';
			route.textContent = `${entry.method} ${entry.path}`;
			consoleObservableLogger.debug(`function(): route.className → ${route.className}`);
			consoleObservableLogger.debug(`function(): route.textContent → ${route.textContent}`);

			item.append(time, status, route);
			consoleObservableLogger.debug(`refreshLog(): route.className → ${route.className}`);
			consoleObservableLogger.debug(`refreshLog(): route.textContent → ${route.textContent}`);
			consoleObservableLogger.error('Exception in refreshLog()');
			list.appendChild(item);
		}
	}

	async function copy(text: string, button: HTMLElement): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copy(text=${text},button=${button})`);
		try {
			await navigator.clipboard.writeText(text);
			const original = button.textContent;
			button.textContent = 'Copied \u2713';
			consoleObservableLogger.debug(`function(): button.textContent → ${button.textContent}`);
			setTimeout(() => { button.textContent = original; }, 1500);
			consoleObservableLogger.debug(`copy(text=${text},button=${button}): button.textContent → ${button.textContent}`);
		} catch {
			toast('Copy failed — check clipboard permissions', true);
			consoleObservableLogger.debug(`<<< Exiting copy(text=${text},button=${button})`);
		}
	}

	let toastTimer: ReturnType<typeof setTimeout> | 0 = 0;
	function toast(message: string, isError = false): void {
		consoleObservableLogger.debug(`>>> Entering toast(message=${message},isError=${isError})`);
		const node = $('toast');
		consoleObservableLogger.debug(`toast(message=${message},isError=${isError}): node → ${node}`);
		node.textContent = message;
		node.dataset.kind = isError ? 'error' : '';
		consoleObservableLogger.debug(`function(): node.textContent → ${node.textContent}`);
		consoleObservableLogger.debug(`function(): node.hidden → ${node.hidden}`);
		node.hidden = false;
		clearTimeout(toastTimer);
		consoleObservableLogger.debug(`<<< Exiting toast(message=${message},isError=${isError})`);
		consoleObservableLogger.debug(`toast(message=${message},isError=${isError}): node.textContent → ${node.textContent}`);
		toastTimer = setTimeout(() => { node.hidden = true; }, 3000);
	}

	async function init(): Promise<void> {
		$('proxy-settings').textContent = vscodeProxySettings;

		editor.addEventListener('input', () => {
			consoleObservableLogger.debug('>>> Entering init()');
			drafts[activeId] = editor.value;
			parseEditor();
			consoleObservableLogger.error('Exception in init():', (e as Error).message, e);
			consoleObservableLogger.debug('<<< Exiting init()');
			debouncedSave();
		});
		responseStatusInput.addEventListener('input', () => {
			// Re-run validation on status change too: schema warnings only apply
			// to 2xx bodies, so the status decides whether they are shown.
			parseEditor();
			debouncedSave();
		});
		presetSelect.addEventListener('change', applyPreset);
		$('overrides-action').addEventListener('click', () => wire(!overridesWired));
		$('copy-map').addEventListener('click', e => {
			copy(`${$('map-from').textContent}\n${$('map-to').textContent}`, e.currentTarget as HTMLElement);
		});
		$('copy-proxy-settings').addEventListener('click', e => {
			copy(vscodeProxySettings, e.currentTarget as HTMLElement);
		});
		$('schema-toggle').addEventListener('click', toggleSchemaSection);
		$('hydrate-schema').addEventListener('click', () => {
			if (!schema) {
				setStatus('Schema unavailable.', 'error');
				return;
			}
			responseStatusInput.value = '200';
			const endpoint = activeEndpoint();
			consoleObservableLogger.debug(`init(): endpoint → ${endpoint}`);
			if (endpoint) {
				endpoint.active = true;
			}
			parseResponseStatus();
			consoleObservableLogger.debug(`init(): endpoint.active → ${endpoint.active}`);
			editor.value = JSON.stringify(hydrateFromSchema(schema), null, '\t');
			drafts[activeId] = editor.value;
			parseEditor();
			void save();
			setStatus('Generated an example from the schema.', 'ok');
		});
		$('clear-cache').addEventListener('click', async () => {
			try {
				const result = await api<CacheResult>('/api/cache', { method: 'DELETE' });
				consoleObservableLogger.debug(`init(): result → ${result}`);
				const count = result.cleared.reduce((total, item) => total + item.files, 0);
				consoleObservableLogger.debug(`init(): count → ${count}`);
				toast(result.cleared.length === 0
					? 'No managed-settings cache found — nothing to clear'
					: `Cleared ${count} cached ${count === 1 ? 'entry' : 'entries'} — restart Local Agent Host to refetch`);
			} catch (e) {
				toast(`Could not clear cache: ${e instanceof Error ? e.message : String(e)}`, true);
			}
		});
		$('clear-log').addEventListener('click', async () => {
			try {
				await api('/api/log', { method: 'DELETE' });
				await refreshLog();
			} catch { /* the poll will catch up */ }
		});

		document.addEventListener('keydown', event => {
			if ((event.metaKey || event.ctrlKey) && event.key === 's') {
				event.preventDefault();
				void save();
			}
		});

		try {
			const state = await api<ServerState>('/api/state');
			applyState(state);
			if (endpoints.length) {
				selectEndpoint(endpoints[0].id);
			}
		} catch (e) {
			// Fall back to the shared endpoint definitions so the GUI still shows
			// what exists (read-only) rather than rendering a blank page.
			endpoints = MOCK_POLICY_ENDPOINTS.map(def => ({ ...def, status: def.presets[0]?.status ?? 200, body: def.presets[0]?.body ?? {} }));
			renderTabs();
			if (endpoints.length) {
				selectEndpoint(endpoints[0].id);
			}
			setStatus(`Failed to load state: ${e instanceof Error ? e.message : String(e)}`, 'error');
			toast('Cannot reach the server. Is it still running?', true);
		}

		await loadSchema();
		await refreshLog();
		setInterval(refreshLog, 2000);
	}

	void init();
})();
