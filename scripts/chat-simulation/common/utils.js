consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @ts-check

/**
 * Shared utilities for chat performance benchmarks and leak checks.
 *
 * Platform: macOS and Linux only. Windows is not supported — several
 * utilities (`sqlite3`, `sleep`, `pkill`) are Unix-specific.
 * CI runs on ubuntu-latest.
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { execSync, execFileSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const DATA_DIR = path.join(ROOT, '.chat-simulation-data');

// -- Config loading ----------------------------------------------------------

/** @param {string} text */
function stripJsoncComments(text) { return text.replace(/\/\/.*/g, '').replace(/\/\*[\s\S]*?\*\//g, ''); }

/**
 * Load a namespaced section from config.jsonc.
 * @param {string} section - Top-level key (e.g. 'perfRegression', 'memLeaks')
 * @returns {Record<string, any>}
 */
function loadConfig(section) {
	consoleObservableLogger.debug(`>>> Entering loadConfig(section=${section})`);
	const raw = fs.readFileSync(path.join(__dirname, '..', 'config.jsonc'), 'utf-8');
	const config = JSON.parse(stripJsoncComments(raw));
	consoleObservableLogger.debug(`loadConfig(section=${section}): raw → ${raw}`);
	consoleObservableLogger.debug(`loadConfig(section=${section}): config → ${config}`);
	return config[section] ?? {};
}

// -- Electron path resolution ------------------------------------------------

/**
 * Derive the VS Code repo root from an Electron executable path.
 * Dev builds live at `<repo>/.build/electron/<app>/`, so we walk up
 * from the path to find the directory containing `.build`.
 * Returns `undefined` if the path doesn't look like a dev build.
 * @param {string} electronPath
 * @returns {string | undefined}
 */
function getRepoRoot(electronPath) {
	consoleObservableLogger.debug(`>>> Entering getRepoRoot(electronPath=${electronPath})`);
	const buildIdx = electronPath.indexOf(`${path.sep}.build${path.sep}`);
	if (buildIdx === -1) {
		// Also check for posix separators (path may be user-supplied)
		const posixIdx = electronPath.indexOf('/.build/');
		consoleObservableLogger.debug(`getRepoRoot(electronPath=${electronPath}): posixIdx → ${posixIdx}`);
		if (posixIdx === -1) { return undefined; }
	consoleObservableLogger.debug(`getRepoRoot(electronPath=${electronPath}): buildIdx → ${buildIdx}`);
		return electronPath.slice(0, posixIdx);
	}
	return electronPath.slice(0, buildIdx);
}

function getElectronPath() {
	consoleObservableLogger.debug('>>> Entering getElectronPath()');
	const product = require(path.join(ROOT, 'product.json'));
	if (process.platform === 'darwin') {
		consoleObservableLogger.debug(`getElectronPath(): product → ${product}`);
		return path.join(ROOT, '.build', 'electron', `${product.nameLong}.app`, 'Contents', 'MacOS', product.nameShort);
	} else if (process.platform === 'linux') {
		return path.join(ROOT, '.build', 'electron', product.applicationName);
	} else {
		consoleObservableLogger.debug('<<< Exiting getElectronPath()');
		return path.join(ROOT, '.build', 'electron', `${product.nameShort}.exe`);
	}
}

/**
 * Returns true if the string looks like a VS Code version or commit hash
 * rather than a file path.
 * @param {string} value
 */
function isVersionString(value) {
	consoleObservableLogger.debug(`>>> Entering isVersionString(value=${value})`);
	if (value === 'insiders' || value === 'stable') { return true; }
	if (/^\d+\.\d+\.\d+/.test(value)) { return true; }
	if (/^[0-9a-f]{7,40}$/.test(value)) { return true; }
	consoleObservableLogger.debug(`<<< Exiting isVersionString(value=${value})`);
	return false;
}

/**
 * Get the built-in extensions directory for a VS Code executable.
 * @param {string} exePath
 * @returns {string | undefined}
 */
function getBuiltinExtensionsDir(exePath) {
	consoleObservableLogger.debug(`>>> Entering getBuiltinExtensionsDir(exePath=${exePath})`);
	if (process.platform === 'darwin') {
		const appDir = exePath.split('/Contents/')[0];
		consoleObservableLogger.debug(`getBuiltinExtensionsDir(exePath=${exePath}): appDir → ${appDir}`);
		return path.join(appDir, 'Contents', 'Resources', 'app', 'extensions');
	} else if (process.platform === 'linux') {
		return path.join(path.dirname(exePath), 'resources', 'app', 'extensions');
	} else {
		consoleObservableLogger.debug(`<<< Exiting getBuiltinExtensionsDir(exePath=${exePath})`);
		return path.join(path.dirname(exePath), 'resources', 'app', 'extensions');
	}
}

/**
 * Resolve a build arg to an executable path.
 * Version strings are downloaded via @vscode/test-electron.
 * @param {string | undefined} buildArg
 * @returns {Promise<string>}
 */
async function resolveBuild(buildArg) {
	consoleObservableLogger.debug(`>>> Entering resolveBuild(buildArg=${buildArg})`);
	if (!buildArg) {
		return getElectronPath();
	}
	if (isVersionString(buildArg)) {
		console.log(`[chat-simulation] Downloading VS Code ${buildArg}...`);
		const { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } = require('@vscode/test-electron');
		const exePath = await downloadAndUnzipVSCode(buildArg);
		console.log(`[chat-simulation] Downloaded: ${exePath}`);

		// Check if copilot is already bundled as a built-in extension
		// (recent Insiders/Stable builds ship it in the app's extensions/ dir).
		const builtinExtDir = getBuiltinExtensionsDir(exePath);
		const hasCopilotBuiltin = builtinExtDir && fs.existsSync(builtinExtDir)
			&& fs.readdirSync(builtinExtDir).some(e => e === 'copilot');

		if (hasCopilotBuiltin) {
			console.log(`[chat-simulation] Copilot is bundled as a built-in extension`);
		} else {
			// Install copilot-chat from the marketplace into our shared
			// extensions dir so it's available when we launch with
			// --extensions-dir=DATA_DIR/extensions.
			const extDir = path.join(DATA_DIR, 'extensions');
			fs.mkdirSync(extDir, { recursive: true });
			const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(exePath);
			const extId = 'GitHub.copilot-chat';
			console.log(`[chat-simulation] Installing ${extId} into ${extDir}...`);
			const { spawnSync } = require('child_process');
			const result = spawnSync(cli, [...cliArgs, '--extensions-dir', extDir, '--install-extension', extId], {
				encoding: 'utf-8',
				stdio: 'pipe',
				shell: process.platform === 'win32',
				timeout: 120_000,
			});
			if (result.status !== 0) {
				console.warn(`[chat-simulation] Extension install exited with ${result.status}: ${(result.stderr || '').substring(0, 500)}`);
			} else {
				console.log(`[chat-simulation] ${extId} installed`);
			}
		}

	consoleObservableLogger.debug(`<<< Exiting resolveBuild(buildArg=${buildArg})`);
		return exePath;
	}
	return path.resolve(buildArg);
}

// -- Storage pre-seeding -----------------------------------------------------

/**
 * Pre-seed the VS Code storage database to prevent the
 * BuiltinChatExtensionEnablementMigration from disabling the copilot
 * extension on fresh user data directories.
 *
 * Requires `sqlite3` on PATH (pre-installed on macOS and Ubuntu).
 * @param {string} userDataDir
 */
function preseedStorage(userDataDir) {
	consoleObservableLogger.debug(`>>> Entering preseedStorage(userDataDir=${userDataDir})`);
	const globalStorageDir = path.join(userDataDir, 'User', 'globalStorage');
	fs.mkdirSync(globalStorageDir, { recursive: true });
	consoleObservableLogger.debug(`preseedStorage(userDataDir=${userDataDir}): globalStorageDir → ${globalStorageDir}`);
	const dbPath = path.join(globalStorageDir, 'state.vscdb');
	consoleObservableLogger.debug(`preseedStorage(userDataDir=${userDataDir}): dbPath → ${dbPath}`);
	const sql = [
		'CREATE TABLE IF NOT EXISTS ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);',
		'INSERT INTO ItemTable (key, value) VALUES (\'builtinChatExtensionEnablementMigration\', \'true\');',
		'INSERT INTO ItemTable (key, value) VALUES (\'chat.tools.global.autoApprove.optIn\', \'true\');',
	].join(' ');
	execFileSync('sqlite3', [dbPath, sql]);
	consoleObservableLogger.debug(`<<< Exiting preseedStorage(userDataDir=${userDataDir})`);
}

// -- Launch helpers ----------------------------------------------------------

/**
 * Build the environment variables for launching VS Code with the mock server.
 * @param {{ url: string }} mockServer
 * @param {{ isDevBuild?: boolean }} [opts]
 * @returns {Record<string, string>}
 */
function buildEnv(mockServer, { isDevBuild = true } = {}) {
	consoleObservableLogger.debug(`>>> Entering buildEnv(mockServer=${mockServer},isDevBuild=${isDevBuild})`);
	/** @type {Record<string, string>} */
	const env = {
		...process.env,
		ELECTRON_ENABLE_LOGGING: '1',
		IS_SCENARIO_AUTOMATION: '1',
		GITHUB_PAT: 'perf-benchmark-fake-pat',
		VSCODE_COPILOT_CHAT_TOKEN: Buffer.from(JSON.stringify({
			token: 'perf-benchmark-fake-token',
			expires_at: Math.floor(Date.now() / 1000) + 3600,
			refresh_in: 1800,
			sku: 'free_limited_copilot',
			individual: true,
			isNoAuthUser: true,
			copilot_plan: 'free',
			organization_login_list: [],
			endpoints: { api: mockServer.url, proxy: mockServer.url },
		})).toString('base64'),
	};
	// Dev-only flags — these tell Electron to load the app from source (out/)
	// instead of the packaged app. Setting them on a stable build causes it
	// to fail to show a window.
	if (isDevBuild) {
		env.NODE_ENV = 'development';
		consoleObservableLogger.debug(`buildEnv(mockServer=${mockServer},isDevBuild=${isDevBuild}): env.NODE_ENV → ${env.NODE_ENV}`);
		consoleObservableLogger.debug(`buildEnv(mockServer=${mockServer},isDevBuild=${isDevBuild}): env.VSCODE_DEV → ${env.VSCODE_DEV}`);
		consoleObservableLogger.debug(`buildEnv(mockServer=${mockServer},isDevBuild=${isDevBuild}): env.VSCODE_CLI → ${env.VSCODE_CLI}`);
		env.VSCODE_DEV = '1';
		env.VSCODE_CLI = '1';
	}
	consoleObservableLogger.debug(`<<< Exiting buildEnv(mockServer=${mockServer},isDevBuild=${isDevBuild})`);
	return env;
}

/**
 * Build the default VS Code launch args.
 * @param {string} userDataDir
 * @param {string} extDir
 * @param {string} logsDir
 * @returns {string[]}
 */
function buildArgs(userDataDir, extDir, logsDir, { isDevBuild = true, extHostInspectPort = 0, traceFile = '', appRoot = ROOT, gcObjectStats = false } = {}) {
	consoleObservableLogger.debug(`>>> Entering buildArgs(userDataDir=${userDataDir},extDir=${extDir},logsDir=${logsDir},isDevBuild=${isDevBuild})`);
	// Chromium switches must come BEFORE the app path (ROOT) — Chromium
	// only processes switches that precede the first non-switch argument.
	const chromiumFlags = [];
	if (traceFile) {
		// IMPORTANT: `disabled-by-default-v8.gc_stats` is intentionally OFF by
		// default. It makes V8 run GC_OBJECT_DUMP_STATISTICS (a full per-type
		// heap object dump) on every major GC, inflating a ~15ms GC pause to
		// ~550ms. When such a GC lands in the measured request window it
		// corrupts timeToFirstToken (bimodal ~250ms vs ~900ms). `v8.gc` +
		// `disabled-by-default-v8.gc` still provide the GC events we count.
		// Opt in via `--gc-object-stats` only for deliberate GC deep-dives
		// (never for timing runs), accepting that timings become unreliable.
		const gcCategories = gcObjectStats
			? 'v8.gc,disabled-by-default-v8.gc,disabled-by-default-v8.gc_stats'
			: 'v8.gc,disabled-by-default-v8.gc';
		chromiumFlags.push(`--enable-tracing=${gcCategories},devtools.timeline,blink.user_timing`);
		chromiumFlags.push(`--trace-startup-file=${traceFile}`);
		chromiumFlags.push(`--enable-tracing-format=json`);
	}
	const args = [
		...chromiumFlags,
		appRoot,
		'--skip-release-notes',
		'--skip-welcome',
		'--disable-telemetry',
		'--disable-updates',
		'--disable-workspace-trust',
		`--user-data-dir=${userDataDir}`,
		`--extensions-dir=${extDir}`,
		`--logsPath=${logsDir}`,
		'--enable-smoke-test-driver',
		'--disable-extensions',
	];
	// vscode-api-tests only exists in the dev build
	if (isDevBuild) {
		args.push('--disable-extension=vscode.vscode-api-tests');
	}
	if (process.platform !== 'darwin') {
		args.push('--disable-gpu');
	}
	if (process.env.CI && process.platform === 'linux') {
		args.push('--no-sandbox');
	}
	// Enable extension host inspector for profiling/heap snapshots
	if (extHostInspectPort > 0) {
		args.push(`--inspect-extensions=${extHostInspectPort}`);
	}
	consoleObservableLogger.debug(`<<< Exiting buildArgs(userDataDir=${userDataDir},extDir=${extDir},logsDir=${logsDir},isDevBuild=${isDevBuild})`);
	return args;
}

/**
 * Write VS Code settings that point the copilot extension at the mock server.
 * @param {string} userDataDir
 * @param {{ url: string }} mockServer
 * @param {Record<string, any>} [overrides]
 */
function writeSettings(userDataDir, mockServer, overrides) {
	consoleObservableLogger.debug(`>>> Entering writeSettings(userDataDir=${userDataDir},mockServer=${mockServer},overrides=${overrides})`);
	const settingsDir = path.join(userDataDir, 'User');
	fs.mkdirSync(settingsDir, { recursive: true });
	fs.writeFileSync(path.join(settingsDir, 'settings.json'), JSON.stringify({
		'github.copilot.advanced.debug.overrideProxyUrl': mockServer.url,
		'github.copilot.advanced.debug.overrideCapiUrl': mockServer.url,
		'chat.allowAnonymousAccess': true,
		// Disable MCP servers — they start async and add unpredictable
		// delay that pollutes perf measurements.
		'chat.mcp.discovery.enabled': false,
		'chat.mcp.enabled': false,
		'github.copilot.chat.githubMcpServer.enabled': false,
		'github.copilot.chat.cli.mcp.enabled': false,
		// Auto-approve all tool invocations (YOLO mode) so tool call
		// scenarios don't block on confirmation dialogs.
		'chat.tools.global.autoApprove': true,
		...overrides,
	}, null, '\t'));
	consoleObservableLogger.debug(`<<< Exiting writeSettings(userDataDir=${userDataDir},mockServer=${mockServer},overrides=${overrides})`);
}

/**
 * Prepare a fresh run directory (clean, create, preseed, write settings).
 * @param {string} runId
 * @param {{ url: string }} mockServer
 * @param {Record<string, any>} [settingsOverrides]
 * @returns {{ userDataDir: string, extDir: string, logsDir: string }}
 */
function prepareRunDir(runId, mockServer, settingsOverrides) {
	consoleObservableLogger.debug(`>>> Entering prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides})`);
	const tmpBase = path.join(os.tmpdir(), 'vscode-chat-simulation');
	const userDataDir = path.join(tmpBase, `run-${runId}`);
	consoleObservableLogger.debug(`prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides}): tmpBase → ${tmpBase}`);
	consoleObservableLogger.debug(`prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides}): userDataDir → ${userDataDir}`);
	const extDir = path.join(DATA_DIR, 'extensions');
	const logsDir = path.join(tmpBase, 'logs', `run-${runId}`);
	consoleObservableLogger.debug(`prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides}): extDir → ${extDir}`);
	// Retry rmSync to handle ENOTEMPTY race conditions from Electron cache locks
	for (let attempt = 0; attempt < 3; attempt++) {
		consoleObservableLogger.debug(`prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides}): logsDir → ${logsDir}`);
		try {
			fs.rmSync(userDataDir, { recursive: true, force: true });
			break;
		} catch (err) {
			consoleObservableLogger.error(`Exception in prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides}): ${err.message}`, err);
			const error = /** @type {NodeJS.ErrnoException} */ (err);
			consoleObservableLogger.debug(`prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides}): error → ${error}`);
			if (attempt < 2 && error.code === 'ENOTEMPTY') {
				require('child_process').execSync(`sleep 0.5`);
			} else {
				throw error;
			}
		}
	}
	fs.mkdirSync(userDataDir, { recursive: true });
	fs.mkdirSync(extDir, { recursive: true });
	fs.mkdirSync(logsDir, { recursive: true });
	preseedStorage(userDataDir);
	writeSettings(userDataDir, mockServer, settingsOverrides);
	consoleObservableLogger.debug(`<<< Exiting prepareRunDir(runId=${runId},mockServer=${mockServer},settingsOverrides=${settingsOverrides})`);
	return { userDataDir, extDir, logsDir };
}

// -- VS Code launch via CDP --------------------------------------------------

// -- Extension host inspector ------------------------------------------------

/** @type {number} */
let nextExtHostPort = 29222;

/** @returns {number} */
function getNextExtHostInspectPort() {
	consoleObservableLogger.debug('>>> Entering getNextExtHostInspectPort()');
	consoleObservableLogger.debug('<<< Exiting getNextExtHostInspectPort()');
	return nextExtHostPort++;
}

/**
 * Connect to the extension host's Node inspector via WebSocket.
 * The extension host must be started with `--inspect-extensions=<port>`.
 *
 * @param {number} port
 * @param {{ verbose?: boolean, timeoutMs?: number }} [opts]
 * @returns {Promise<{ send: (method: string, params?: any) => Promise<any>, on: (event: string, listener: (params: any) => void) => void, close: () => void, port: number }>}
 */
async function connectToExtHostInspector(port, opts = {}) {
	consoleObservableLogger.debug(`>>> Entering connectToExtHostInspector(port=${port},opts=${opts})`);
	const { verbose = false, timeoutMs = 30_000 } = opts;

	// Wait for the inspector endpoint to be available
	const deadline = Date.now() + timeoutMs;
	consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): deadline → ${deadline}`);
	/** @type {any} */
	let wsUrl;
	while (Date.now() < deadline) {
		try {
			const targets = await getJson(`http://127.0.0.1:${port}/json`);
			consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): targets → ${targets}`);
			if (targets.length > 0 && targets[0].webSocketDebuggerUrl) {
				wsUrl = targets[0].webSocketDebuggerUrl;
				consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): wsUrl → ${wsUrl}`);
				consoleObservableLogger.debug(`>>> Entering getJson(url=${url})`);
				const _start = Date.now();
				consoleObservableLogger.debug(`<<< Exiting getJson(url=${url})`);
				consoleObservableLogger.info(`getJson(url=${url}): API call took ${Date.now() - _start} ms`);
				break;
			}
		} catch { }
		await new Promise(r => setTimeout(r, 500));
	}
	if (!wsUrl) {
		throw new Error(`Timed out waiting for extension host inspector on port ${port}`);
	}

	if (verbose) {
		console.log(`  [ext-host] Connected to inspector: ${wsUrl}`);
	}

	const WebSocket = require('ws');
	consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): WebSocket → ${WebSocket}`);
	const ws = new WebSocket(wsUrl);
	consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): ws → ${ws}`);
	await new Promise((resolve, reject) => {
		ws.once('open', resolve);
		ws.once('error', reject);
	});

	let msgId = 1;
	/** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void }>} */
	const pending = new Map();
	consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): pending → ${pending}`);
	/** @type {Map<string, ((params: any) => void)[]>} */
	const eventListeners = new Map();
	consoleObservableLogger.debug(`connectToExtHostInspector(port=${port},opts=${opts}): eventListeners → ${eventListeners}`);

	ws.on('message', (/** @type {Buffer} */ data) => {
		const msg = JSON.parse(data.toString());
		if (msg.id !== undefined) {
			const p = pending.get(msg.id);
			if (p) {
				pending.delete(msg.id);
				if (msg.error) { p.reject(new Error(msg.error.message)); }
				else { p.resolve(msg.result); }
			}
		} else if (msg.method) {
			const listeners = eventListeners.get(msg.method) || [];
			for (const listener of listeners) { listener(msg.params); }
		}
	});

	return {
		port,
		/**
		 * @param {string} method
		 * @param {any} [params]
		 * @returns {Promise<any>}
		 */
		send(method, params) {
			consoleObservableLogger.debug(`>>> Entering send(method=${method},params=${params})`);
			consoleObservableLogger.debug(`<<< Exiting send(method=${method},params=${params})`);
			return new Promise((resolve, reject) => {
				const id = msgId++;
				consoleObservableLogger.debug(`send(method=${method},params=${params}): id → ${id}`);
				pending.set(id, { resolve, reject });
				ws.send(JSON.stringify({ id, method, params }));
				setTimeout(() => {
					if (pending.has(id)) {
						pending.delete(id);
						reject(new Error(`Inspector call timed out: ${method}`));
					}
				}, 30_000);
			});
		},
		/**
		 * @param {string} event
		 * @param {(params: any) => void} listener
		 */
		on(event, listener) {
			consoleObservableLogger.debug(`>>> Entering on(event=${event},listener=${listener})`);
			const list = eventListeners.get(event) || [];
			list.push(listener);
			consoleObservableLogger.debug(`on(event=${event},listener=${listener}): list → ${list}`);
			eventListeners.set(event, list);
			consoleObservableLogger.debug(`<<< Exiting on(event=${event},listener=${listener})`);
		},
		close() {
			consoleObservableLogger.debug('>>> Entering close()');
			ws.close();
			consoleObservableLogger.debug('<<< Exiting close()');
		},
	};
}

/**
 * Fetch JSON from a URL. Used to probe the CDP endpoint.
 * @param {string} url
 * @returns {Promise<any>}
 */
function getJson(url) {
	consoleObservableLogger.debug(`>>> Entering getJson(url=${url})`);
	const _start = Date.now();
	return new Promise((resolve, reject) => {
		http.get(url, res => {
			consoleObservableLogger.debug(`<<< Exiting getJson(url=${url})`);
			let data = '';
			res.on('data', chunk => { data += chunk; });
			res.on('end', () => {
				try { resolve(JSON.parse(data)); }
				catch { reject(new Error(`Invalid JSON from ${url}`)); }
			});
		}).on('error', reject);
	});
	consoleObservableLogger.info(`getJson(url=${url}): API call took ${Date.now() - _start} ms`);
}

/**
 * Wait until VS Code exposes its CDP endpoint.
 * @param {number} port
 * @param {number} timeoutMs
 * @returns {Promise<void>}
 */
async function waitForCDP(port, timeoutMs = 60_000) {
	consoleObservableLogger.debug(`>>> Entering waitForCDP(port=${port},timeoutMs=${timeoutMs})`);
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			await getJson(`http://127.0.0.1:${port}/json/version`);
			return;
		} catch {
			consoleObservableLogger.error(`Exception in waitForCDP(port=${port},timeoutMs=${timeoutMs}): (no error binding)`);
			await new Promise(r => setTimeout(r, 500));
		}
	}
	consoleObservableLogger.debug(`waitForCDP(port=${port},timeoutMs=${timeoutMs}): deadline → ${deadline}`);
	throw new Error(`Timed out waiting for CDP on port ${port}`);
}

/**
 * Find the workbench page among all CDP pages.
 * For dev builds this checks for `globalThis.driver` (smoke-test driver).
 * For stable builds it checks for `.monaco-workbench` in the DOM.
 * @param {import('playwright').Browser} browser
 * @param {number} timeoutMs
 * @returns {Promise<import('playwright').Page>}
 */
async function findWorkbenchPage(browser, timeoutMs = 60_000) {
	consoleObservableLogger.debug(`>>> Entering findWorkbenchPage(browser=${browser},timeoutMs=${timeoutMs})`);
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		consoleObservableLogger.debug(`findWorkbenchPage(browser=${browser},timeoutMs=${timeoutMs}): deadline → ${deadline}`);
		const pages = browser.contexts().flatMap(ctx => ctx.pages());
		consoleObservableLogger.debug(`findWorkbenchPage(browser=${browser},timeoutMs=${timeoutMs}): pages → ${pages}`);
		for (const page of pages) {
			const hasWorkbench = await page.evaluate(() =>
				// @ts-ignore
				!!globalThis.driver?.whenWorkbenchRestored || !!document.querySelector('.monaco-workbench')
			).catch(() => false);
			consoleObservableLogger.error(`Exception in findWorkbenchPage(browser=${browser},timeoutMs=${timeoutMs}): (no error binding)`);
			consoleObservableLogger.debug(`findWorkbenchPage(browser=${browser},timeoutMs=${timeoutMs}): hasWorkbench → ${hasWorkbench}`);
			if (hasWorkbench) {
				consoleObservableLogger.debug(`<<< Exiting findWorkbenchPage(browser=${browser},timeoutMs=${timeoutMs})`);
				return page;
			}
		}
		await new Promise(r => setTimeout(r, 500));
	}
	throw new Error('Timed out waiting for the workbench page');
}

/** @type {number} */
let nextPort = 19222;

/**
 * Launch VS Code via child_process and connect via CDP.
 * Works with dev builds, insiders, and stable releases.
 *
 * @param {string} executable - Path to the VS Code executable (Electron binary or CLI)
 * @param {string[]} launchArgs - Arguments to pass to the executable
 * @param {Record<string, string>} env - Environment variables
 * @param {{ verbose?: boolean }} [opts]
 * @returns {Promise<{ page: import('playwright').Page, browser: import('playwright').Browser, close: () => Promise<void> }>}
 */
async function launchVSCode(executable, launchArgs, env, opts = {}) {
	consoleObservableLogger.debug(`>>> Entering launchVSCode(executable=${executable},launchArgs=${launchArgs},env=${env},opts=${opts})`);
	const { chromium } = require('playwright');
	const port = nextPort++;

	const args = [`--remote-debugging-port=${port}`, ...launchArgs];
	const isShell = process.platform === 'win32';

	if (opts.verbose) {
		console.log(`  [launch] ${executable} ${args.slice(0, 3).join(' ')} ... (port ${port})`);
	}

	const child = spawn(executable, args, {
		cwd: ROOT,
		env,
		shell: isShell,
		stdio: opts.verbose ? 'inherit' : ['ignore', 'ignore', 'ignore'],
	});

	// Track early exit
	let exitError = /** @type {Error | null} */ (null);
	child.once('exit', (code, signal) => {
		if (!exitError) {
			exitError = new Error(`VS Code exited before CDP connected (code=${code} signal=${signal})`);
		}
	});

	// Wait for CDP
	try {
		await waitForCDP(port);
	} catch (e) {
		consoleObservableLogger.error(`Exception in launchVSCode(executable=${executable},launchArgs=${launchArgs},env=${env},opts=${opts}): ${e.message}`, e);
		if (exitError) { throw exitError; }
		throw e;
	}

	const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
	const page = await findWorkbenchPage(browser);

	return {
		page,
		browser,
		close: async () => {
			// Trigger app.quit() so Chromium flushes trace buffers and
			// writes --trace-startup-file. Using Cmd+Q / Alt+F4 triggers
			// the full Electron quit lifecycle including trace flush.
			// window.close() only closes the BrowserWindow without
			// triggering app-level quit.
			try {
				const quitKey = process.platform === 'darwin' ? 'Meta+KeyQ' : 'Alt+F4';
				await page.keyboard.press(quitKey);
			} catch {
				// Page may already be closed
			}
			const pid = child.pid;
			// Wait for graceful exit (up to 30s for trace flush)
			await new Promise(resolve => {
				const timer = setTimeout(() => {
					if (pid) {
						try { execSync(`pkill -9 -P ${pid}`, { stdio: 'ignore' }); }
						catch { }
					}
					child.kill('SIGKILL');
					resolve(undefined);
				}, 30_000);
				child.once('exit', () => { clearTimeout(timer); resolve(undefined); });
			});
			// Disconnect CDP after the process has exited
			await browser.close().catch(() => { });
			// Kill crashpad handler — it self-daemonizes and outlives the
			// parent. Wait briefly for it to detach, then kill by pattern.
			await new Promise(r => setTimeout(r, 500));
			try { execSync('pkill -9 -f crashpad_handler.*vscode-chat-simulation', { stdio: 'ignore' }); }
			catch { }
		},
	};
	consoleObservableLogger.debug(`<<< Exiting launchVSCode(executable=${executable},launchArgs=${launchArgs},env=${env},opts=${opts})`);
}

// -- Statistics --------------------------------------------------------------

/**
 * @param {number[]} values
 */
function median(values) {
	consoleObservableLogger.debug(`>>> Entering median(values=${values})`);
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	consoleObservableLogger.debug(`median(values=${values}): sorted → ${sorted}`);
	consoleObservableLogger.debug(`median(values=${values}): mid → ${mid}`);
	return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Remove outliers using IQR method.
 * @param {number[]} values
 * @returns {number[]}
 */
function removeOutliers(values) {
	consoleObservableLogger.debug(`>>> Entering removeOutliers(values=${values})`);
	if (values.length < 4) { return values; }
	const sorted = [...values].sort((a, b) => a - b);
	consoleObservableLogger.debug(`removeOutliers(values=${values}): sorted → ${sorted}`);
	const q1 = sorted[Math.floor(sorted.length * 0.25)];
	consoleObservableLogger.debug(`removeOutliers(values=${values}): q1 → ${q1}`);
	const q3 = sorted[Math.floor(sorted.length * 0.75)];
	consoleObservableLogger.debug(`removeOutliers(values=${values}): q3 → ${q3}`);
	const iqr = q3 - q1;
	const lo = q1 - 1.5 * iqr;
	const hi = q3 + 1.5 * iqr;
	consoleObservableLogger.debug(`<<< Exiting removeOutliers(values=${values})`);
	return sorted.filter(v => v >= lo && v <= hi);
}

/**
 * Regularized incomplete beta function I_x(a, b) via continued fraction.
 * Used for computing t-distribution CDF / p-values.
 * @param {number} x
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function betaIncomplete(x, a, b) {
	consoleObservableLogger.debug(`>>> Entering betaIncomplete(x=${x},a=${a},b=${b})`);
	if (x <= 0) { return 0; }
	if (x >= 1) { return 1; }
	// Use symmetry relation when x > (a+1)/(a+b+2) for better convergence
	if (x > (a + 1) / (a + b + 2)) {
		return 1 - betaIncomplete(1 - x, b, a);
	}
	// Log-beta via Stirling: lnBeta(a,b) = lnGamma(a)+lnGamma(b)-lnGamma(a+b)
	const lnBeta = lnGamma(a) + lnGamma(b) - lnGamma(a + b);
	consoleObservableLogger.debug(`betaIncomplete(x=${x},a=${a},b=${b}): lnBeta → ${lnBeta}`);
	const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b - lnBeta) / a;
	consoleObservableLogger.debug(`betaIncomplete(x=${x},a=${a},b=${b}): front → ${front}`);
	// Lentz's continued fraction
	const maxIter = 200;
	const eps = 1e-14;
	let c = 1, d = 1 - (a + b) * x / (a + 1);
	consoleObservableLogger.debug(`betaIncomplete(x=${x},a=${a},b=${b}): c → ${c}`);
	if (Math.abs(d) < eps) { d = eps; }
	d = 1 / d;
	let result = d;
	for (let m = 1; m <= maxIter; m++) {
		// Even step
		let num = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
		consoleObservableLogger.debug(`betaIncomplete(x=${x},a=${a},b=${b}): num → ${num}`);
		d = 1 + num * d; if (Math.abs(d) < eps) { d = eps; } d = 1 / d;
		c = 1 + num / c; if (Math.abs(c) < eps) { c = eps; }
		result *= d * c;
		// Odd step
		num = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
		d = 1 + num * d; if (Math.abs(d) < eps) { d = eps; } d = 1 / d;
		c = 1 + num / c; if (Math.abs(c) < eps) { c = eps; }
		const delta = d * c;
		result *= delta;
		if (Math.abs(delta - 1) < eps) { break; }
	}
	consoleObservableLogger.debug(`betaIncomplete(x=${x},a=${a},b=${b}): result → ${result}`);
	return front * result;
}

/**
 * Log-gamma via Lanczos approximation.
 * @param {number} z
 * @returns {number}
 */
function lnGamma(z) {
	consoleObservableLogger.debug(`>>> Entering lnGamma(z=${z})`);
	const g = 7;
	const coef = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
		771.32342877765313, -176.61502916214059, 12.507343278686905,
		-0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
	if (z < 0.5) {
		return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
	}
	z -= 1;
	let x = coef[0];
	for (let i = 1; i < g + 2; i++) { x += coef[i] / (z + i); }
	const t = z + g + 0.5;
	consoleObservableLogger.debug(`<<< Exiting lnGamma(z=${z})`);
	return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Two-tailed p-value from t-distribution.
 * @param {number} t - t-statistic
 * @param {number} df - degrees of freedom
 * @returns {number}
 */
function tDistPValue(t, df) {
	consoleObservableLogger.debug(`>>> Entering tDistPValue(t=${t},df=${df})`);
	const x = df / (df + t * t);
	consoleObservableLogger.debug(`tDistPValue(t=${t},df=${df}): x → ${x}`);
	return betaIncomplete(x, df / 2, 0.5);
}

/**
 * Welch's t-test for two independent samples (unequal variance).
 * @param {number[]} a - Sample 1 (e.g., baseline values)
 * @param {number[]} b - Sample 2 (e.g., current values)
 * @returns {{ t: number, df: number, pValue: number, significant: boolean, confidence: string } | null}
 */
function welchTTest(a, b) {
	consoleObservableLogger.debug(`>>> Entering welchTTest(a=${a},b=${b})`);
	if (a.length < 2 || b.length < 2) { return null; }
	const meanA = a.reduce((s, v) => s + v, 0) / a.length;
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): meanA → ${meanA}`);
	const meanB = b.reduce((s, v) => s + v, 0) / b.length;
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): meanB → ${meanB}`);
	const varA = a.reduce((s, v) => s + (v - meanA) ** 2, 0) / (a.length - 1);
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): varA → ${varA}`);
	const varB = b.reduce((s, v) => s + (v - meanB) ** 2, 0) / (b.length - 1);
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): varB → ${varB}`);
	const seA = varA / a.length;
	const seB = varB / b.length;
	const seDiff = Math.sqrt(seA + seB);
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): seDiff → ${seDiff}`);
	if (seDiff === 0) { return null; }
	const t = (meanB - meanA) / seDiff;
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): t → ${t}`);
	// Welch-Satterthwaite degrees of freedom
	const df = (seA + seB) ** 2 / ((seA ** 2) / (a.length - 1) + (seB ** 2) / (b.length - 1));
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): df → ${df}`);
	const pValue = tDistPValue(t, df);
	consoleObservableLogger.debug(`welchTTest(a=${a},b=${b}): pValue → ${pValue}`);
	const significant = pValue < 0.05;
	let confidence;
	if (pValue < 0.01) { confidence = 'high'; }
	else if (pValue < 0.05) { confidence = 'medium'; }
	else if (pValue < 0.1) { confidence = 'low'; }
	else { confidence = 'none'; }
	consoleObservableLogger.debug(`<<< Exiting welchTTest(a=${a},b=${b})`);
	return { t: Math.round(t * 100) / 100, df: Math.round(df * 10) / 10, pValue: Math.round(pValue * 1000) / 1000, significant, confidence };
}

/**
 * Compute robust stats for a metric array.
 * @param {number[]} raw
 */
function robustStats(raw) {
	consoleObservableLogger.debug(`>>> Entering robustStats(raw=${raw})`);
	const valid = raw.filter(v => v >= 0);
	if (valid.length === 0) { return null; }
	consoleObservableLogger.debug(`robustStats(raw=${raw}): valid → ${valid}`);
	const cleaned = removeOutliers(valid);
	consoleObservableLogger.debug(`robustStats(raw=${raw}): cleaned → ${cleaned}`);
	if (cleaned.length === 0) { return null; }
	const sorted = [...cleaned].sort((a, b) => a - b);
	consoleObservableLogger.debug(`robustStats(raw=${raw}): sorted → ${sorted}`);
	const med = median(sorted);
	consoleObservableLogger.debug(`robustStats(raw=${raw}): med → ${med}`);
	const p95 = sorted[Math.min(Math.floor(sorted.length * 0.95), sorted.length - 1)];
	consoleObservableLogger.debug(`robustStats(raw=${raw}): p95 → ${p95}`);
	const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
	consoleObservableLogger.debug(`robustStats(raw=${raw}): mean → ${mean}`);
	const variance = sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / sorted.length;
	consoleObservableLogger.debug(`robustStats(raw=${raw}): variance → ${variance}`);
	const stddev = Math.sqrt(variance);
	consoleObservableLogger.debug(`robustStats(raw=${raw}): stddev → ${stddev}`);
	const cv = mean > 0 ? stddev / mean : 0;
	consoleObservableLogger.debug(`<<< Exiting robustStats(raw=${raw})`);
	return {
		median: Math.round(med * 100) / 100,
		p95: Math.round(p95 * 100) / 100,
		min: sorted[0],
		max: sorted[sorted.length - 1],
		mean: Math.round(mean * 100) / 100,
		stddev: Math.round(stddev * 100) / 100,
		cv: Math.round(cv * 1000) / 1000,
		n: sorted.length,
		nOutliers: valid.length - cleaned.length,
	};
}

/**
 * Simple linear regression slope (y per unit x).
 * @param {number[]} values
 */
function linearRegressionSlope(values) {
	consoleObservableLogger.debug(`>>> Entering linearRegressionSlope(values=${values})`);
	const n = values.length;
	if (n < 2) { return 0; }
	let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
	for (let i = 0; i < n; i++) {
		sumX += i;
		sumY += values[i];
		sumXY += i * values[i];
		sumX2 += i * i;
	}
	consoleObservableLogger.debug(`<<< Exiting linearRegressionSlope(values=${values})`);
	return (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
}

/**
 * Format a single metric line for console output.
 * @param {number[]} values
 * @param {string} label
 * @param {string} unit
 */
function summarize(values, label, unit) {
	consoleObservableLogger.debug(`>>> Entering summarize(values=${values},label=${label},unit=${unit})`);
	const s = robustStats(values);
	if (!s) { return `  ${label}: (no data)`; }
	consoleObservableLogger.debug(`summarize(values=${values},label=${label},unit=${unit}): s → ${s}`);
	const cv = s.cv > 0.15 ? ` cv=${(s.cv * 100).toFixed(0)}%⚠` : ` cv=${(s.cv * 100).toFixed(0)}%`;
	consoleObservableLogger.debug(`summarize(values=${values},label=${label},unit=${unit}): cv → ${cv}`);
	const outliers = s.nOutliers > 0 ? ` (${s.nOutliers} outlier${s.nOutliers > 1 ? 's' : ''} removed)` : '';
	consoleObservableLogger.debug(`summarize(values=${values},label=${label},unit=${unit}): outliers → ${outliers}`);
	return `  ${label}: median=${s.median}${unit}, p95=${s.p95}${unit},${cv}${outliers} [n=${s.n}]`;
}

/**
 * Compute duration between two chat perf marks.
 * @param {Array<{name: string, startTime: number}>} marks
 * @param {string} from
 * @param {string} to
 */
function markDuration(marks, from, to) {
	consoleObservableLogger.debug(`>>> Entering markDuration(marks=${marks},from=${from},to=${to})`);
	const fromMark = marks.find(m => m.name.endsWith('/' + from));
	const toMark = marks.find(m => m.name.endsWith('/' + to));
	consoleObservableLogger.debug(`markDuration(marks=${marks},from=${from},to=${to}): fromMark → ${fromMark}`);
	if (fromMark && toMark) {
	consoleObservableLogger.debug(`markDuration(marks=${marks},from=${from},to=${to}): toMark → ${toMark}`);
		return toMark.startTime - fromMark.startTime;
	}
	return -1;
}

/** @type {Array<[string, string, string]>} */
const METRIC_DEFS = [
	['timeToFirstToken', 'timing', 'ms'],
	['timeToComplete', 'timing', 'ms'],
	['timeToRenderComplete', 'timing', 'ms'],
	['timeToUIUpdated', 'timing', 'ms'],
	['instructionCollectionTime', 'timing', 'ms'],
	['agentInvokeTime', 'timing', 'ms'],
	['heapDelta', 'memory', 'MB'],
	['heapDeltaPostGC', 'memory', 'MB'],
	['gcDurationMs', 'memory', 'ms'],
	['layoutCount', 'rendering', ''],
	['layoutDurationMs', 'rendering', 'ms'],
	['recalcStyleCount', 'rendering', ''],
	['forcedReflowCount', 'rendering', ''],
	['longTaskCount', 'rendering', ''],
	['longAnimationFrameCount', 'rendering', ''],
	['longAnimationFrameTotalMs', 'rendering', 'ms'],
	['frameCount', 'rendering', ''],
	['compositeLayers', 'rendering', ''],
	['paintCount', 'rendering', ''],
	['extHostHeapUsedBefore', 'extHost', 'MB'],
	['extHostHeapUsedAfter', 'extHost', 'MB'],
	['extHostHeapDelta', 'extHost', 'MB'],
	['extHostHeapDeltaPostGC', 'extHost', 'MB'],
];

module.exports = {
	ROOT,
	DATA_DIR,
	METRIC_DEFS,
	loadConfig,
	getElectronPath,
	getRepoRoot,
	isVersionString,
	resolveBuild,
	preseedStorage,
	buildEnv,
	buildArgs,
	writeSettings,
	prepareRunDir,
	median,
	removeOutliers,
	robustStats,
	welchTTest,
	linearRegressionSlope,
	summarize,
	markDuration,
	launchVSCode,
	getNextExtHostInspectPort,
	connectToExtHostInspector,
};
