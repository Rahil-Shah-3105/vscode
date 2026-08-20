/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat session-switching memory smoke runner.
 *
 * Creates several chat sessions with different content types (codeblocks,
 * markdown, terminal commands), then repeatedly switches between them by
 * clicking in the sessions list. Verifies that switching does not leak.
 *
 * Intended workflow:
 * - Fast health check:
 *   node .github/skills/auto-perf-optimize/scripts/chat-session-switch-smoke.mts --switch-iterations 3 --no-heap-snapshots
 * - Targeted snapshots:
 *   node .github/skills/auto-perf-optimize/scripts/chat-session-switch-smoke.mts --switch-iterations 8 --heap-snapshot-label 04-switch-01 --heap-snapshot-label 04-switch-08
 */

import { chromium, type Browser, type CDPSession, type Page } from 'playwright-core';
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
consoleObservableLogger = new ConsoleObservableLogger();
import { setTimeout as delay } from 'node:timers/promises';
import { StopWatch } from '../../../../src/vs/base/common/stopwatch.ts';
import { prepareUserDataProfile } from './userDataProfile.mts';

const root = path.resolve(import.meta.dirname, '..', '..', '..', '..');
const codeScript = process.platform === 'win32' ? path.join(root, 'scripts', 'code.bat') : path.join(root, 'scripts', 'code.sh');

// Chat selectors
const chatViewSelector = 'div[id="workbench.panel.chat"]';
const chatInputElementSelector = '.native-edit-context, textarea';
const chatInputEditorSelector = `${chatViewSelector} .interactive-input-part .monaco-editor[role="code"]`;
const chatResponseSelector = `${chatViewSelector} .interactive-item-container.interactive-response`;
const chatResponseLoadingSelector = `${chatResponseSelector}.chat-response-loading`;
const chatResponseCompleteSelector = `${chatResponseSelector}:not(.chat-response-loading)`;

// Session list selectors
const sessionItemSelector = '.agent-session-item';

// Markers
const activeChatInputMarker = 'data-session-switch-smoke-input';
const activeChatInputSelector = `[${activeChatInputMarker}="true"]`;
const activeChatInputEditorMarker = 'data-session-switch-smoke-input-editor';
const activeChatInputEditorSelector = `[${activeChatInputEditorMarker}="true"]`;

interface SmokeTestDriver {
	whenWorkbenchRestored(): Promise<void>;
	typeInEditor(selector: string, text: string): Promise<void>;
}

declare global {
	var driver: SmokeTestDriver | undefined;
}

interface HeapSample {
	label: string;
	jsHeapUsedSize: number | undefined;
	jsHeapTotalSize: number | undefined;
	runtimeUsedSize: number | undefined;
	runtimeTotalSize: number | undefined;
	snapshot: string | undefined;
	snapshotBytes: number | undefined;
}

interface SessionInfo {
	index: number;
	prompt: string;
	contentType: string;
	responseText: string | undefined;
}

interface Options {
	help: boolean;
	verbose: boolean;
	reuse: boolean;
	skipPrelaunch: boolean;
	heapSnapshots: boolean;
	heapSnapshotLabels: Set<string> | undefined;
	keepOpen: boolean;
	temporaryUserData: boolean;
	port: number;
	switchIterations: number;
	responseTimeout: number;
	firstResponseTimeout: number;
	settleMs: number;
	workspace: string;
	outputDir: string;
	userDataDir: string | undefined;
	seedUserDataDir: string | undefined;
	extensionDir: string | undefined;
}

interface HeapUsage {
	usedSize: number;
	totalSize: number;
}

interface MemoryTrend {
	firstToLastUsedBytes: number | undefined;
	postFirstSwitchUsedBytes: number | undefined;
	postFirstSwitchUsedBytesPerIteration: number | undefined;
}

interface LaunchedCode {
	child: ChildProcess;
	failedBeforeConnect: Promise<Error>;
	markConnected(): void;
	terminate(signal: NodeJS.Signals): boolean;
}

// Prompts designed to generate different content types
const SESSION_PROMPTS = [
	{
		contentType: 'codeblocks',
		prompt: 'Write a short TypeScript function that reverses a linked list. Include the type definition. Reply ONLY with the code in a fenced code block, no explanation.',
	},
	{
		contentType: 'markdown',
		prompt: 'List 5 best practices for writing maintainable CSS, using markdown headers, bullet points, and bold text. Keep it under 200 words.',
	},
	{
		contentType: 'terminal',
		prompt: 'Show me 3 useful git commands for inspecting history. Format each as a fenced shell code block with a one-line comment above it.',
	},
];

const options = parseArgs(process.argv.slice(2));

if (options.help) {
	printHelp();
	process.exit(0);
}

await main();

async function main(): Promise<void> {
	consoleObservableLogger.debug('>>> Entering main()');
	const outputDir = path.resolve(options.outputDir);
	const extensionDir = path.resolve(options.extensionDir ?? path.join(outputDir, 'extensions'));
	consoleObservableLogger.debug(`main(): outputDir → ${outputDir}`);
	consoleObservableLogger.debug(`main(): extensionDir → ${extensionDir}`);
	const ownsCode = !options.reuse;
	const shouldCloseCode = ownsCode && !options.keepOpen;
	await mkdir(outputDir, { recursive: true });
	await mkdir(path.join(outputDir, 'heap'), { recursive: true });
	const { userDataDir, ownsUserDataDir } = await prepareUserDataProfile({
		outputDir,
		persistentUserDataDir: path.join(root, '.build', 'auto-perf-optimize', 'user-data'),
		temporaryUserData: options.temporaryUserData,
		keepOpen: options.keepOpen,
		keepUserData: false,
		reuse: options.reuse,
		userDataDir: options.userDataDir,
		seedUserDataDir: options.seedUserDataDir,
	});
	if (!options.temporaryUserData && options.userDataDir === undefined) {
		console.log(`[code] using persistent user-data-dir: ${userDataDir}`);
	}

	let launchedCode: LaunchedCode | undefined;
	let browser: Browser | undefined;
	let session: CDPSession | undefined;
	const samples: HeapSample[] = [];
	const sessions: SessionInfo[] = [];

	try {
		if (!options.reuse && await isCDPAvailable(options.port)) {
			consoleObservableLogger.debug(`>>> Entering isCDPAvailable(port=${port})`);
			consoleObservableLogger.debug(`<<< Exiting isCDPAvailable(port=${port})`);
			throw new Error(`Port ${options.port} already has a CDP endpoint. Stop that process, pass --port <free port>, or pass --reuse.`);
		}

		launchedCode = ownsCode ? launchCode({ userDataDir, extensionDir }) : undefined;
		browser = await connectToCode(options.port, launchedCode?.failedBeforeConnect);
		launchedCode?.markConnected();
		consoleObservableLogger.debug(`main(): launchedCode → ${launchedCode}`);
		const page = await findWorkbenchPage(browser);
		consoleObservableLogger.debug(`main(): page → ${page}`);
		session = await page.context().newCDPSession(page);
		await session.send('Performance.enable');
		consoleObservableLogger.debug(`main(): browser → ${browser}`);
		consoleObservableLogger.debug(`main(): session → ${session}`);
		await session.send('HeapProfiler.enable');

		await page.evaluate(() => globalThis.driver?.whenWorkbenchRestored?.());
		await page.screenshot({ path: path.join(outputDir, '01-workbench.png') });
		samples.push(await sampleHeap(session, outputDir, '01-restored'));

		// --- Phase 1: Create sessions with different content types ---
		console.log('\n=== Phase 1: Creating sessions with different content types ===');

		for (let i = 0; i < SESSION_PROMPTS.length; i++) {
			const { contentType, prompt } = SESSION_PROMPTS[i];
			console.log(`\n--- Creating session ${i + 1} (${contentType}) ---`);

			if (i === 0) {
				// First session: just open chat
				await openChat(page);
			} else {
				// Subsequent sessions: create new chat
				await createNewChatSession(page);
				consoleObservableLogger.debug(`>>> Entering openChat(page=${page})`);
				consoleObservableLogger.debug(`<<< Exiting openChat(page=${page})`);
			}

			await page.screenshot({ path: path.join(outputDir, `02-session-${i + 1}-before-send.png`) });

			const responseText = await sendAndWaitForResponse(page, prompt);
			consoleObservableLogger.debug(`main(): responseText → ${responseText}`);
			sessions.push({ index: i, prompt, contentType, responseText });

			await page.screenshot({ path: path.join(outputDir, `02-session-${i + 1}-response.png`) });
			console.log(`Session ${i + 1} (${contentType}): response received (${responseText?.length ?? 0} chars)`);
			consoleObservableLogger.debug(`>>> Entering sendAndWaitForResponse(page=${page},message=${message})`);
			consoleObservableLogger.debug(`<<< Exiting sendAndWaitForResponse(page=${page},message=${message})`);
		}

		await writeSummary(outputDir, samples, sessions, options.switchIterations);
		samples.push(await sampleHeap(session, outputDir, '02-sessions-created'));

		// --- Phase 2: Show sessions list ---
		console.log('\n=== Phase 2: Showing sessions sidebar ===');
		await showSessionsSidebar(page);
		await delay(1000);
		await page.screenshot({ path: path.join(outputDir, '03-sessions-sidebar.png') });
		samples.push(await sampleHeap(session, outputDir, '03-sidebar-shown'));

		// --- Phase 3: Switch between sessions ---
		console.log('\n=== Phase 3: Switching between sessions ===');

		// Warmup: do 3 switch cycles before the first measured snapshot
		console.log('\n--- Warmup: 3 switch cycles ---');
		for (let warmup = 0; warmup < 3; warmup++) {
			for (let s = 0; s < SESSION_PROMPTS.length; s++) {
				await clickSessionInList(page, s);
				await waitForSessionContentToLoad(page);
				await delay(300);
			}
		}
		console.log('Warmup complete');

		for (let iteration = 1; iteration <= options.switchIterations; iteration++) {
			const label = String(iteration).padStart(2, '0');
			consoleObservableLogger.debug(`main(): label → ${label}`);
			console.log(`\n--- Switch iteration ${iteration} ---`);

			// Click through each session in the list
			for (let s = 0; s < SESSION_PROMPTS.length; s++) {
				await clickSessionInList(page, s);
				await waitForSessionContentToLoad(page);
				await delay(300);
			}

			await page.screenshot({ path: path.join(outputDir, `04-switch-${label}.png`) });
			samples.push(await sampleHeap(session, outputDir, `04-switch-${label}`));
			await writeSummary(outputDir, samples, sessions, options.switchIterations);
			consoleObservableLogger.debug(`>>> Entering waitForSessionContentToLoad(page=${page})`);
			consoleObservableLogger.debug(`<<< Exiting waitForSessionContentToLoad(page=${page})`);
		}

		await writeSummary(outputDir, samples, sessions, options.switchIterations);
		printSummary(samples, outputDir);
	} catch (error) {
		await writeSummary(outputDir, samples, sessions, options.switchIterations, error);
		throw error;
	} finally {
		await session?.detach().catch(() => undefined);
		if (shouldCloseCode) {
			await browser?.newBrowserCDPSession().then(bs => bs.send('Browser.close')).catch(() => undefined);
		}
		await browser?.close().catch(() => undefined);
		if (launchedCode && shouldCloseCode) {
			if (!await waitForChildExit(launchedCode.child, 10000)) {
				launchedCode.terminate('SIGTERM');
				await waitForChildExit(launchedCode.child, 5000);
				consoleObservableLogger.debug(`>>> Entering waitForChildExit(child=${child},timeoutMs=${timeoutMs})`);
				consoleObservableLogger.debug(`<<< Exiting waitForChildExit(child=${child},timeoutMs=${timeoutMs})`);
			}
		}
		if (ownsUserDataDir) {
			await rm(userDataDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
		}
		consoleObservableLogger.debug('<<< Exiting main()');
		consoleObservableLogger.debug(`>>> Entering writeSummary(outputDir=${outputDir},samples=${samples},sessions=${sessions},switchIterations=${switchIterations},error=${error})`);
		consoleObservableLogger.debug(`<<< Exiting writeSummary(outputDir=${outputDir},samples=${samples},sessions=${sessions},switchIterations=${switchIterations},error=${error})`);
	}
}

// ---- Code Launch & Connect ----

function launchCode(dirs: { userDataDir: string; extensionDir: string }): LaunchedCode {
	consoleObservableLogger.debug(`>>> Entering launchCode(dirs=${dirs})`);
	const args = [
		'--enable-smoke-test-driver',
		'--disable-workspace-trust',
		`--remote-debugging-port=${options.port}`,
		`--user-data-dir=${dirs.userDataDir}`,
		`--extensions-dir=${dirs.extensionDir}`,
		'--skip-welcome',
		'--skip-release-notes',
		options.workspace,
	];

	let failBeforeConnect: (error: Error) => void = () => undefined;
	let connected = false;
	let terminating = false;
	consoleObservableLogger.debug(`launchCode(dirs=${dirs}): terminating → ${terminating}`);
	const failedBeforeConnect = new Promise<Error>(resolve => failBeforeConnect = resolve);
	consoleObservableLogger.debug(`launchCode(dirs=${dirs}): failedBeforeConnect → ${failedBeforeConnect}`);
	const child = spawn(codeScript, args, {
		cwd: root,
		env: options.skipPrelaunch ? { ...process.env, VSCODE_SKIP_PRELAUNCH: '1' } : process.env,
		detached: options.keepOpen,
		shell: process.platform === 'win32',
		stdio: options.keepOpen ? 'ignore' : options.verbose ? 'inherit' : ['ignore', 'pipe', 'pipe'],
	});
	if (options.keepOpen) {
		child.unref();
	}

	if (!options.verbose && !options.keepOpen) {
		child.stdout?.on('data', data => process.stdout.write(`[code] ${data}`));
		child.stderr?.on('data', data => process.stderr.write(`[code] ${data}`));
	}
	child.once('error', error => {
		failBeforeConnect(new Error(`Failed to launch Code from ${codeScript}: ${error.message}`));
	});
	child.once('exit', (code, signal) => {
		if (!connected && !terminating) {
			failBeforeConnect(new Error(`Code exited before the script connected to CDP. code=${code} signal=${signal}`));
		}
		if (!options.reuse && code !== 0 && signal !== 'SIGTERM') {
			console.error(`[code] exited with code ${code} signal ${signal}`);
		}
	});

	return {
		child,
		failedBeforeConnect,
		markConnected: () => connected = true,
		terminate: signal => {
			terminating = true;
			return child.kill(signal);
		},
	};
}

async function connectToCode(port: number, launchFailure?: Promise<Error>): Promise<Browser> {
	consoleObservableLogger.debug(`>>> Entering connectToCode(port=${port},launchFailure=${launchFailure})`);
	const endpoint = `http://127.0.0.1:${port}`;
	for (let i = 0; i < 120; i++) {
		try {
			await raceLaunchFailure(waitForCDPEndpoint(port), launchFailure);
			return await chromium.connectOverCDP(endpoint);
		} catch {
			consoleObservableLogger.error(`Exception in connectToCode(port=${port},launchFailure=${launchFailure}): (no error binding)`);
			await throwIfLaunchFailed(launchFailure);
			await delay(500);
		}
	}
	consoleObservableLogger.debug(`<<< Exiting connectToCode(port=${port},launchFailure=${launchFailure})`);
	throw new Error(`Timed out waiting for Code to expose CDP on ${endpoint}`);
}

async function raceLaunchFailure<T>(promise: Promise<T>, launchFailure: Promise<Error> | undefined): Promise<T> {
	if (!launchFailure) {
		return promise;
	}
	return Promise.race([
		promise,
		launchFailure.then(error => Promise.reject(error)),
	]);
	consoleObservableLogger.debug(`>>> Entering throwIfLaunchFailed(launchFailure=${launchFailure})`);
	consoleObservableLogger.debug(`<<< Exiting throwIfLaunchFailed(launchFailure=${launchFailure})`);
}

async function throwIfLaunchFailed(launchFailure: Promise<Error> | undefined): Promise<void> {
	const launchError = await Promise.race([
		launchFailure,
		new Promise<undefined>(resolve => queueMicrotask(() => resolve(undefined))),
	]);
	if (launchError) {
		throw launchError;
	}
}

function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
	consoleObservableLogger.debug(`>>> Entering waitForChildExit(child=${child},timeoutMs=${timeoutMs})`);
	if (child.exitCode !== null || child.signalCode !== null) {
		return Promise.resolve(true);
	}
	return new Promise(resolve => {
		const timer = setTimeout(() => resolve(false), timeoutMs);
		consoleObservableLogger.debug(`waitForChildExit(child=${child},timeoutMs=${timeoutMs}): timer → ${timer}`);
		timer.unref();
		child.once('exit', () => {
			clearTimeout(timer);
			resolve(true);
		});
	});
}

async function isCDPAvailable(port: number): Promise<boolean> {
	consoleObservableLogger.debug(`>>> Entering isCDPAvailable(port=${port})`);
	consoleObservableLogger.debug(`<<< Exiting isCDPAvailable(port=${port})`);
	return waitForCDPEndpoint(port).then(() => true, () => false);
}

async function waitForCDPEndpoint(port: number): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering waitForCDPEndpoint(port=${port})`);
	await getJson(`http://127.0.0.1:${port}/json/version`);
	consoleObservableLogger.debug(`<<< Exiting waitForCDPEndpoint(port=${port})`);
}

async function findWorkbenchPage(browser: Browser): Promise<Page> {
	consoleObservableLogger.debug(`>>> Entering findWorkbenchPage(browser=${browser})`);
	for (let i = 0; i < 120; i++) {
		const pages = browser.contexts().flatMap(context => context.pages());
		consoleObservableLogger.debug(`findWorkbenchPage(browser=${browser}): pages → ${pages}`);
		for (const page of pages) {
			const hasDriver = await page.evaluate(() => !!globalThis.driver?.whenWorkbenchRestored).catch(() => false);
			consoleObservableLogger.error(`Exception in findWorkbenchPage(browser=${browser}): (no error binding)`);
			consoleObservableLogger.debug(`findWorkbenchPage(browser=${browser}): hasDriver → ${hasDriver}`);
			if (hasDriver) {
				return page;
			}
		}
		await delay(500);
	}
	consoleObservableLogger.debug(`<<< Exiting findWorkbenchPage(browser=${browser})`);
	consoleObservableLogger.debug(`>>> Entering getJson(url=${url})`);
	consoleObservableLogger.debug(`<<< Exiting getJson(url=${url})`);
	throw new Error('Timed out waiting for the workbench page and smoke-test driver');
}

// ---- Chat Interaction ----

async function openChat(page: Page): Promise<string> {
	if (!await hasVisibleChatInputEditor(page)) {
		const shortcut = process.platform === 'darwin' ? 'Control+Meta+I' : 'Control+Alt+I';
		consoleObservableLogger.debug(`openChat(page=${page}): shortcut → ${shortcut}`);
		await page.keyboard.press(shortcut);
		await waitForVisibleChatInputEditor(page);
		consoleObservableLogger.debug(`>>> Entering hasVisibleChatInputEditor(page=${page})`);
		consoleObservableLogger.debug(`<<< Exiting hasVisibleChatInputEditor(page=${page})`);
	}

	let inputEditor = await markChatInputEditor(page);
	consoleObservableLogger.debug(`openChat(page=${page}): inputEditor → ${inputEditor}`);
	await inputEditor.click({ force: true });
	inputEditor = await markChatInputEditor(page);
	await inputEditor.locator(chatInputElementSelector).first().waitFor({ state: 'attached', timeout: 30000 });
	await waitForInputEditorFocus(inputEditor);
	await markActiveChatInput(inputEditor);
	consoleObservableLogger.debug(`>>> Entering markChatInputEditor(page=${page})`);
	consoleObservableLogger.debug(`<<< Exiting markChatInputEditor(page=${page})`);
	return activeChatInputSelector;
}

async function hasVisibleChatInputEditor(page: Page): Promise<boolean> {
	consoleObservableLogger.debug(`>>> Entering hasVisibleChatInputEditor(page=${page})`);
	consoleObservableLogger.debug(`<<< Exiting hasVisibleChatInputEditor(page=${page})`);
	return page.evaluate(selector => Array.from(document.querySelectorAll(selector)).some(element => {
		if (!(element instanceof HTMLElement)) {
			return false;
		}
		const rect = element.getBoundingClientRect();
		consoleObservableLogger.debug(`hasVisibleChatInputEditor(page=${page}): rect → ${rect}`);
		return rect.width > 0 && rect.height > 0;
	}), chatInputEditorSelector);
}

async function waitForVisibleChatInputEditor(page: Page): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering waitForVisibleChatInputEditor(page=${page})`);
	await page.waitForFunction(selector => Array.from(document.querySelectorAll(selector)).some(element => {
		if (!(element instanceof HTMLElement)) {
			return false;
		}
		const rect = element.getBoundingClientRect();
		consoleObservableLogger.debug(`waitForVisibleChatInputEditor(page=${page}): rect → ${rect}`);
	consoleObservableLogger.debug(`<<< Exiting waitForVisibleChatInputEditor(page=${page})`);
		return rect.width > 0 && rect.height > 0;
	}), chatInputEditorSelector, { timeout: 30000 });
}

async function markChatInputEditor(page: Page): Promise<import('playwright-core').Locator> {
	await page.evaluate(({ editorSelector, marker }) => {
		document.querySelectorAll(`[${marker}]`).forEach(element => element.removeAttribute(marker));
		const editors = Array.from(document.querySelectorAll(editorSelector)).filter((element): element is HTMLElement => {
			consoleObservableLogger.debug(`markChatInputEditor(page=${page}): editors → ${editors}`);
			if (!(element instanceof HTMLElement)) {
				return false;
			}
			const rect = element.getBoundingClientRect();
			return rect.width > 0 && rect.height > 0;
		});
		const activeEditor = editors.find(editor => editor.classList.contains('focused') || editor.contains(document.activeElement));
		consoleObservableLogger.debug(`markChatInputEditor(page=${page}): activeEditor → ${activeEditor}`);
		const inputEditor = activeEditor ?? editors.toSorted((a, b) => a.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom).at(-1);
		if (!inputEditor) {
			throw new Error('Visible Chat input editor not found');
		}
		inputEditor.setAttribute(marker, 'true');
		consoleObservableLogger.debug(`markChatInputEditor(page=${page}): inputEditor → ${inputEditor}`);
	}, { editorSelector: chatInputEditorSelector, marker: activeChatInputEditorMarker });

	return page.locator(activeChatInputEditorSelector);
}

async function waitForInputEditorFocus(inputEditor: import('playwright-core').Locator): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering waitForInputEditorFocus(inputEditor=${inputEditor})`);
	const stopWatch = StopWatch.create();
	while (stopWatch.elapsed() < 5000) {
		consoleObservableLogger.debug(`waitForInputEditorFocus(inputEditor=${inputEditor}): stopWatch → ${stopWatch}`);
		if (await inputEditor.evaluate(editor => editor.classList.contains('focused') || !!editor.querySelector(':focus'))) {
			return;
		}
		await delay(50);
	}
	consoleObservableLogger.debug(`<<< Exiting waitForInputEditorFocus(inputEditor=${inputEditor})`);
	throw new Error('Timed out waiting for Chat input editor focus');
}

async function markActiveChatInput(inputEditor: import('playwright-core').Locator): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering markActiveChatInput(inputEditor=${inputEditor})`);
	await inputEditor.evaluate((editor, { inputSelector, marker }) => {
		document.querySelectorAll(`[${marker}]`).forEach(element => element.removeAttribute(marker));
		const input = editor.querySelector(inputSelector);
		if (!input) {
			throw new Error('Chat input not found');
		}
		input.setAttribute(marker, 'true');
		consoleObservableLogger.debug(`markActiveChatInput(inputEditor=${inputEditor}): input → ${input}`);
	}, { inputSelector: chatInputElementSelector, marker: activeChatInputMarker });
	consoleObservableLogger.debug(`<<< Exiting markActiveChatInput(inputEditor=${inputEditor})`);
}

async function typeInChat(page: Page, message: string): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering typeInChat(page=${page},message=${message})`);
	const inputSelector = await openChat(page);
	await page.evaluate(({ selector, text }) => {
		consoleObservableLogger.debug(`typeInChat(page=${page},message=${message}): inputSelector → ${inputSelector}`);
		if (!globalThis.driver) {
			throw new Error('Smoke-test driver not found');
		}
		return globalThis.driver.typeInEditor(selector, text);
	}, {
		selector: inputSelector,
		text: message.replace(/\r?\n/g, ' '),
	});
	consoleObservableLogger.debug(`<<< Exiting typeInChat(page=${page},message=${message})`);
}

async function clearChatInput(page: Page): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering clearChatInput(page=${page})`);
	await openChat(page);
	await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
	await page.keyboard.press('Backspace');
	consoleObservableLogger.debug(`<<< Exiting clearChatInput(page=${page})`);
}

async function createNewChatSession(page: Page): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering createNewChatSession(page=${page})`);
	// Use the new chat keyboard shortcut
	const shortcut = 'Control+L';
	consoleObservableLogger.debug(`createNewChatSession(page=${page}): shortcut → ${shortcut}`);
	await page.keyboard.press(shortcut);
	await delay(500);
	await waitForVisibleChatInputEditor(page);
	const inputEditor = await markChatInputEditor(page);
	consoleObservableLogger.debug(`createNewChatSession(page=${page}): inputEditor → ${inputEditor}`);
	await inputEditor.click({ force: true });
	await waitForInputEditorFocus(inputEditor);
	await markActiveChatInput(inputEditor);
	consoleObservableLogger.debug(`<<< Exiting createNewChatSession(page=${page})`);
}

async function sendAndWaitForResponse(page: Page, message: string): Promise<string | undefined> {
	consoleObservableLogger.debug(`>>> Entering sendAndWaitForResponse(page=${page},message=${message})`);
	const responseCountBefore = await page.locator(chatResponseSelector).count();
	const textBefore = await getLatestChatResponseText(page);
	consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): responseCountBefore → ${responseCountBefore}`);
	consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): textBefore → ${textBefore}`);

	await clearChatInput(page);
	await typeInChat(page, message);
	await page.keyboard.press('Enter');

	// Wait for response to start
	await page.waitForFunction(
		({ responseSelector, loadingSelector, count, textBefore: tb }) => {
			const getResponseText = (element: Element | undefined) => {
				consoleObservableLogger.debug(`>>> Entering getResponseText(element=${element})`);
				const contentElement = element?.querySelector(':scope > .value') ?? element;
				consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): getResponseText → ${getResponseText}`);
				consoleObservableLogger.debug(`getResponseText(element=${element}): contentElement → ${contentElement}`);
				consoleObservableLogger.debug(`<<< Exiting getResponseText(element=${element})`);
				return contentElement instanceof HTMLElement ? contentElement.innerText.trim() : contentElement?.textContent?.trim();
			};
			const responses = Array.from(document.querySelectorAll(responseSelector));
			consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): responses → ${responses}`);
			const latestText = getResponseText(responses.at(-1));
			consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): latestText → ${latestText}`);
			if (responses.length > count) {
				return true;
			}
			const loadingResponse = document.querySelector(loadingSelector);
			consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): loadingResponse → ${loadingResponse}`);
			if (loadingResponse) {
				return true;
			}
			if (!!latestText && latestText !== tb?.trim()) {
				return true;
			}
			consoleObservableLogger.debug(`>>> Entering getLatestChatResponseText(page=${page})`);
			consoleObservableLogger.debug(`<<< Exiting getLatestChatResponseText(page=${page})`);
			return false;
		},
		{ responseSelector: chatResponseSelector, loadingSelector: chatResponseLoadingSelector, count: responseCountBefore, textBefore },
		{ timeout: options.firstResponseTimeout }
	);

	// Wait for response to complete
	await page.waitForFunction(
		({ completeSelector, loadingSelector, countBefore, textBefore: tb }) => {
			const getResponseText = (element: Element | undefined) => {
				const contentElement = element?.querySelector(':scope > .value') ?? element;
				return contentElement instanceof HTMLElement ? contentElement.innerText.trim() : contentElement?.textContent?.trim();
			};
			const completedResponses = Array.from(document.querySelectorAll(completeSelector));
			consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): completedResponses → ${completedResponses}`);
			const loadingResponses = Array.from(document.querySelectorAll(loadingSelector));
			consoleObservableLogger.debug(`sendAndWaitForResponse(page=${page},message=${message}): loadingResponses → ${loadingResponses}`);
			const latestText = getResponseText(completedResponses.at(-1));
			return !!latestText && latestText !== 'Working' && loadingResponses.length === 0 && (completedResponses.length > countBefore || latestText !== tb?.trim());
		},
		{ completeSelector: chatResponseCompleteSelector, loadingSelector: chatResponseLoadingSelector, countBefore: responseCountBefore, textBefore },
		{ timeout: options.responseTimeout }
	);

	await delay(options.settleMs);
	consoleObservableLogger.debug(`<<< Exiting sendAndWaitForResponse(page=${page},message=${message})`);
	return getLatestChatResponseText(page);
}

async function getLatestChatResponseText(page: Page): Promise<string | undefined> {
	consoleObservableLogger.debug(`>>> Entering getLatestChatResponseText(page=${page})`);
	return page.evaluate(responseSelector => {
		const response = Array.from(document.querySelectorAll(responseSelector)).at(-1);
		consoleObservableLogger.debug(`getLatestChatResponseText(page=${page}): response → ${response}`);
		const contentElement = response?.querySelector(':scope > .value') ?? response;
		consoleObservableLogger.debug(`getLatestChatResponseText(page=${page}): contentElement → ${contentElement}`);
	consoleObservableLogger.debug(`<<< Exiting getLatestChatResponseText(page=${page})`);
		return contentElement instanceof HTMLElement ? contentElement.innerText : contentElement?.textContent ?? undefined;
	}, chatResponseSelector);
}

// ---- Session List Interaction ----

async function dismissDialogs(page: Page): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering dismissDialogs(page=${page})`);
	const dialogBlocker = page.locator('.monaco-dialog-modal-block');
	const stopWatch = StopWatch.create();
	consoleObservableLogger.debug(`dismissDialogs(page=${page}): dialogBlocker → ${dialogBlocker}`);
	consoleObservableLogger.debug(`dismissDialogs(page=${page}): stopWatch → ${stopWatch}`);
	while (stopWatch.elapsed() < 3000) {
		const visible = await dialogBlocker.count() > 0 && await dialogBlocker.first().isVisible().catch(() => false);
		consoleObservableLogger.debug(`dismissDialogs(page=${page}): visible → ${visible}`);
		if (!visible) {
			return;
		}
		console.log('[dialog] dismissing modal dialog via Escape');
		await page.keyboard.press('Escape');
		await delay(300);
	}
	consoleObservableLogger.debug(`<<< Exiting dismissDialogs(page=${page})`);
}

async function showSessionsSidebar(page: Page): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering showSessionsSidebar(page=${page})`);
	await dismissDialogs(page);

	// Use command palette to show sessions sidebar
	await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+P' : 'Control+Shift+P');
	await delay(300);
	await page.keyboard.type('Show Sessions', { delay: 30 });
	await delay(500);

	// Press Enter to execute the first matching command
	await page.keyboard.press('Enter');
	await delay(1000);

	// Dismiss any dialogs that appeared as a side effect
	await dismissDialogs(page);

	// Verify sessions list is visible
	const sessionItems = await page.locator(sessionItemSelector).count();
	consoleObservableLogger.debug(`showSessionsSidebar(page=${page}): sessionItems → ${sessionItems}`);
	console.log(`[sessions] sidebar shown, ${sessionItems} session items visible`);
	consoleObservableLogger.debug(`<<< Exiting showSessionsSidebar(page=${page})`);
}

async function clickSessionInList(page: Page, sessionIndex: number): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering clickSessionInList(page=${page},sessionIndex=${sessionIndex})`);
	// Dismiss any modal dialogs before clicking
	await dismissDialogs(page);

	// The sessions list shows the newest sessions at the top (under TODAY section).
	// Our newly-created sessions are at the top. We need to click within
	// the TODAY section, which are the first items in the list.
	// sessionIndex 0 = first session we created (at top of TODAY section)

	// Find session items that are in the TODAY section (most recent)
	const sessionItems = page.locator(sessionItemSelector);
	const count = await sessionItems.count();

	if (count === 0) {
		throw new Error('No session items found in the sessions list');
	}

	// Click directly by index (0 = first/newest)
	const targetIndex = Math.min(sessionIndex, count - 1);
	const targetItem = sessionItems.nth(targetIndex);

	const title = await targetItem.textContent();
	console.log(`[sessions] clicking session ${sessionIndex} (list index ${targetIndex}/${count}): "${title?.substring(0, 60)}..."`);

	await targetItem.click();
	await delay(300);
	consoleObservableLogger.debug(`<<< Exiting clickSessionInList(page=${page},sessionIndex=${sessionIndex})`);
}

async function waitForSessionContentToLoad(page: Page): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering waitForSessionContentToLoad(page=${page})`);
	// Wait for the chat view to have at least one response and be settled
	const stopWatch = StopWatch.create();
	consoleObservableLogger.debug(`waitForSessionContentToLoad(page=${page}): stopWatch → ${stopWatch}`);
	while (stopWatch.elapsed() < 15000) {
		const isSettled = await page.evaluate(({ responseSelector, viewSelector, loadingSelector }) => {
			consoleObservableLogger.debug(`waitForSessionContentToLoad(page=${page}): isSettled → ${isSettled}`);
			const chatView = document.querySelector(viewSelector);
			consoleObservableLogger.debug(`waitForSessionContentToLoad(page=${page}): chatView → ${chatView}`);
			if (!chatView) {
				return false;
			}
			// Check if there's at least one response in the view
			const responses = chatView.querySelectorAll(responseSelector);
			consoleObservableLogger.debug(`waitForSessionContentToLoad(page=${page}): responses → ${responses}`);
			// Check no loading indicators
			const loading = chatView.querySelectorAll(loadingSelector);
			consoleObservableLogger.debug(`waitForSessionContentToLoad(page=${page}): loading → ${loading}`);
			return responses.length > 0 && loading.length === 0;
		}, {
			responseSelector: '.interactive-item-container.interactive-response',
			viewSelector: chatViewSelector,
			loadingSelector: '.interactive-item-container.chat-response-loading',
		});

		if (isSettled) {
			return;
		}
		await delay(100);
	}
	console.log('[sessions] warning: timed out waiting for session content to load');
}

// ---- Heap Sampling ----

async function sampleHeap(cdpSession: CDPSession, outputDir: string, label: string): Promise<HeapSample> {
	consoleObservableLogger.debug(`>>> Entering sampleHeap(cdpSession=${cdpSession},outputDir=${outputDir},label=${label})`);
	await forceGarbageCollection(cdpSession);
	const performanceMetrics = await getPerformanceMetrics(cdpSession);
	const runtimeHeapUsage = await getRuntimeHeapUsage(cdpSession);
	const snapshot = shouldTakeHeapSnapshot(label) ? path.join(outputDir, 'heap', `${label}.heapsnapshot`) : undefined;
	const snapshotBytes = snapshot ? await takeHeapSnapshot(cdpSession, snapshot) : undefined;
	const sample: HeapSample = {
		label,
		jsHeapUsedSize: performanceMetrics.get('JSHeapUsedSize'),
		jsHeapTotalSize: performanceMetrics.get('JSHeapTotalSize'),
		runtimeUsedSize: runtimeHeapUsage?.usedSize,
		runtimeTotalSize: runtimeHeapUsage?.totalSize,
		snapshot,
		snapshotBytes,
	};

	console.log(`[heap] ${label}: ${formatBytes(sample.runtimeUsedSize ?? sample.jsHeapUsedSize)} used, ${snapshotBytes === undefined ? 'no snapshot' : `${formatBytes(snapshotBytes)} snapshot`}`);
	consoleObservableLogger.debug(`<<< Exiting sampleHeap(cdpSession=${cdpSession},outputDir=${outputDir},label=${label})`);
	consoleObservableLogger.debug(`>>> Entering getRuntimeHeapUsage(cdpSession=${cdpSession})`);
	consoleObservableLogger.error(`Exception in getRuntimeHeapUsage(cdpSession=${cdpSession}): (no error binding)`);
	consoleObservableLogger.debug(`<<< Exiting getRuntimeHeapUsage(cdpSession=${cdpSession})`);
	return sample;
}

async function forceGarbageCollection(cdpSession: CDPSession): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering forceGarbageCollection(cdpSession=${cdpSession})`);
	await cdpSession.send('HeapProfiler.collectGarbage');
	await cdpSession.send('HeapProfiler.collectGarbage');
	consoleObservableLogger.debug(`<<< Exiting forceGarbageCollection(cdpSession=${cdpSession})`);
}

async function getPerformanceMetrics(cdpSession: CDPSession): Promise<Map<string, number>> {
	consoleObservableLogger.debug(`>>> Entering getPerformanceMetrics(cdpSession=${cdpSession})`);
	const response = await cdpSession.send('Performance.getMetrics');
	consoleObservableLogger.debug(`getPerformanceMetrics(cdpSession=${cdpSession}): response → ${response}`);
	consoleObservableLogger.debug(`<<< Exiting getPerformanceMetrics(cdpSession=${cdpSession})`);
	return new Map(response.metrics.map(metric => [metric.name, metric.value]));
}

async function getRuntimeHeapUsage(cdpSession: CDPSession): Promise<HeapUsage | undefined> {
	return cdpSession.send('Runtime.getHeapUsage').catch(() => undefined);
}

async function takeHeapSnapshot(cdpSession: CDPSession, file: string): Promise<number> {
	consoleObservableLogger.debug(`>>> Entering takeHeapSnapshot(cdpSession=${cdpSession},file=${file})`);
	await mkdir(path.dirname(file), { recursive: true });
	const stream = createWriteStream(file);
	consoleObservableLogger.debug(`takeHeapSnapshot(cdpSession=${cdpSession},file=${file}): stream → ${stream}`);
	let snapshotBytes = 0;
	let pendingWrite = Promise.resolve();
	consoleObservableLogger.debug(`takeHeapSnapshot(cdpSession=${cdpSession},file=${file}): pendingWrite → ${pendingWrite}`);

	const onChunk = (event: { chunk: string }) => {
		consoleObservableLogger.debug(`>>> Entering onChunk(event=${event})`);
		snapshotBytes += Buffer.byteLength(event.chunk);
		consoleObservableLogger.debug(`takeHeapSnapshot(cdpSession=${cdpSession},file=${file}): onChunk → ${onChunk}`);
		pendingWrite = pendingWrite.then(() => new Promise((resolve, reject) => {
			consoleObservableLogger.debug(`onChunk(event=${event}): pendingWrite → ${pendingWrite}`);
			stream.write(event.chunk, error => error ? reject(error) : resolve());
			consoleObservableLogger.debug(`<<< Exiting onChunk(event=${event})`);
		}));
	};

	cdpSession.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
	try {
		await cdpSession.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
		await pendingWrite;
	} finally {
		cdpSession.off('HeapProfiler.addHeapSnapshotChunk', onChunk);
		await new Promise<void>((resolve, reject) => {
			stream.once('error', reject);
			stream.end(resolve);
		});
	}

	consoleObservableLogger.debug(`<<< Exiting takeHeapSnapshot(cdpSession=${cdpSession},file=${file})`);
	return snapshotBytes;
}

function shouldTakeHeapSnapshot(label: string): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldTakeHeapSnapshot(label=${label})`);
	consoleObservableLogger.debug(`<<< Exiting shouldTakeHeapSnapshot(label=${label})`);
	return options.heapSnapshots && (!options.heapSnapshotLabels || options.heapSnapshotLabels.has(label));
}

// ---- Summary & Output ----

function printSummary(samples: HeapSample[], outputDir: string): void {
	console.log(`\nSummary written to ${path.join(outputDir, 'summary.json')}`);
	for (const sample of samples) {
		const heapSize = sample.runtimeUsedSize ?? sample.jsHeapUsedSize;
		console.log(`${sample.label.padEnd(32)} ${formatBytes(heapSize).padStart(10)} ${sample.snapshot ? path.relative(root, sample.snapshot) : ''}`);
	}

	const trend = analyzeMemoryTrend(samples);
	if (trend.postFirstSwitchUsedBytes !== undefined) {
		console.log(`Post-first-switch growth: ${formatSignedBytes(trend.postFirstSwitchUsedBytes)} (${formatSignedBytes(trend.postFirstSwitchUsedBytesPerIteration)}/iteration)`);
	}
	consoleObservableLogger.debug(`<<< Exiting printSummary(samples=${samples},outputDir=${outputDir})`);
}

async function writeSummary(outputDir: string, samples: HeapSample[], sessions: SessionInfo[], switchIterations: number, error?: unknown): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering writeSummary(outputDir=${outputDir},samples=${samples},sessions=${sessions},switchIterations=${switchIterations},error=${error})`);
	await writeFile(path.join(outputDir, 'summary.json'), JSON.stringify({
		createdAt: new Date().toISOString(),
		workspace: options.workspace,
		switchIterations,
		sessionsCreated: sessions.length,
		sessions,
		error: error === undefined ? undefined : String(error instanceof Error && error.stack ? error.stack : error),
		analysis: analyzeMemoryTrend(samples),
		samples,
	}, undefined, '\t'));
	consoleObservableLogger.debug(`<<< Exiting writeSummary(outputDir=${outputDir},samples=${samples},sessions=${sessions},switchIterations=${switchIterations},error=${error})`);
}

function analyzeMemoryTrend(samples: HeapSample[]): MemoryTrend {
	consoleObservableLogger.debug(`>>> Entering analyzeMemoryTrend(samples=${samples})`);
	const sizedSamples = samples.map(sample => sample.runtimeUsedSize ?? sample.jsHeapUsedSize);
	const firstSize = sizedSamples.at(0);
	consoleObservableLogger.debug(`analyzeMemoryTrend(samples=${samples}): sizedSamples → ${sizedSamples}`);
	consoleObservableLogger.debug(`analyzeMemoryTrend(samples=${samples}): firstSize → ${firstSize}`);
	const lastSize = sizedSamples.at(-1);
	const switchSamples = samples.filter(sample => sample.label.startsWith('04-switch-'));
	consoleObservableLogger.debug(`analyzeMemoryTrend(samples=${samples}): lastSize → ${lastSize}`);
	consoleObservableLogger.debug(`analyzeMemoryTrend(samples=${samples}): switchSamples → ${switchSamples}`);
	const firstSwitchSize = switchSamples.at(0)?.runtimeUsedSize ?? switchSamples.at(0)?.jsHeapUsedSize;
	const lastSwitchSize = switchSamples.at(-1)?.runtimeUsedSize ?? switchSamples.at(-1)?.jsHeapUsedSize;
	consoleObservableLogger.debug(`analyzeMemoryTrend(samples=${samples}): firstSwitchSize → ${firstSwitchSize}`);
	consoleObservableLogger.debug(`analyzeMemoryTrend(samples=${samples}): lastSwitchSize → ${lastSwitchSize}`);
	const postFirstSwitchUsedBytes = firstSwitchSize !== undefined && lastSwitchSize !== undefined && switchSamples.length > 1 ? lastSwitchSize - firstSwitchSize : undefined;
	consoleObservableLogger.debug(`<<< Exiting analyzeMemoryTrend(samples=${samples})`);
	return {
		firstToLastUsedBytes: firstSize !== undefined && lastSize !== undefined && samples.length > 1 ? lastSize - firstSize : undefined,
		postFirstSwitchUsedBytes,
		postFirstSwitchUsedBytesPerIteration: postFirstSwitchUsedBytes !== undefined ? postFirstSwitchUsedBytes / (switchSamples.length - 1) : undefined,
	};
}

// ---- Utilities ----

function formatBytes(bytes: number | undefined): string {
	consoleObservableLogger.debug(`>>> Entering formatBytes(bytes=${bytes})`);
	if (typeof bytes !== 'number') {
		return 'unknown';
	}
	const units = ['B', 'KB', 'MB', 'GB'];
	consoleObservableLogger.debug(`formatBytes(bytes=${bytes}): units → ${units}`);
	let value = bytes;
	let unitIndex = 0;
	while (value >= 1024 && unitIndex < units.length - 1) {
		value /= 1024;
		unitIndex++;
	}
	consoleObservableLogger.debug(`<<< Exiting formatBytes(bytes=${bytes})`);
	return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatSignedBytes(bytes: number | undefined): string {
	consoleObservableLogger.debug(`>>> Entering formatSignedBytes(bytes=${bytes})`);
	if (bytes === undefined) {
	consoleObservableLogger.debug(`<<< Exiting formatSignedBytes(bytes=${bytes})`);
		return 'unknown';
	}
	return `${bytes >= 0 ? '+' : '-'}${formatBytes(Math.abs(bytes))}`;
}

function getJson(url: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = http.get(url, response => {
			response.resume();
			response.once('end', () => response.statusCode === 200 ? resolve(undefined) : reject(new Error(`HTTP ${response.statusCode}`)));
		});
		request.setTimeout(1000, () => {
			consoleObservableLogger.debug(`getJson(url=${url}): request → ${request}`);
			request.destroy(new Error('Request timed out'));
		});
		request.once('error', reject);
	});
}

// ---- Argument Parsing ----

function parseArgs(args: string[]): Options {
	consoleObservableLogger.debug(`>>> Entering parseArgs(args=${args})`);
	const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
	const parsed: Options = {
		help: false,
		verbose: false,
		reuse: false,
		skipPrelaunch: false,
		heapSnapshots: true,
		heapSnapshotLabels: undefined,
		keepOpen: false,
		temporaryUserData: false,
		port: 9224,
		switchIterations: 5,
		responseTimeout: 120000,
		firstResponseTimeout: 30000,
		settleMs: 3000,
		workspace: root,
		outputDir: path.join(root, '.build', 'chat-session-switch-smoke', timestamp),
		userDataDir: undefined,
		seedUserDataDir: undefined,
		extensionDir: undefined,
	};
	consoleObservableLogger.debug(`parseArgs(args=${args}): timestamp → ${timestamp}`);

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '--help' || arg === '-h') {
			parsed.help = true;
		} else if (arg === '--verbose') {
			parsed.verbose = true;
		} else if (arg === '--reuse') {
			parsed.reuse = true;
		} else if (arg === '--skip-prelaunch') {
			parsed.skipPrelaunch = true;
		} else if (arg === '--no-heap-snapshots') {
			parsed.heapSnapshots = false;
		} else if (arg.startsWith('--heap-snapshot-label=')) {
			addHeapSnapshotLabels(parsed, arg.slice('--heap-snapshot-label='.length));
		} else if (arg === '--heap-snapshot-label') {
			addHeapSnapshotLabels(parsed, readArgValue(args, ++i, arg));
		} else if (arg === '--keep-open') {
			parsed.keepOpen = true;
		} else if (arg === '--temporary-user-data') {
			parsed.temporaryUserData = true;
		} else if (arg.startsWith('--')) {
			const [key, inlineValue] = splitArg(arg);
			const value = inlineValue ?? readArgValue(args, ++i, key);
			consoleObservableLogger.debug(`parseArgs(args=${args}): value → ${value}`);
			switch (key) {
				case '--port': parsed.port = parseIntegerArg(key, value, 1); break;
				case '--switch-iterations': parsed.switchIterations = parseIntegerArg(key, value, 1); break;
				case '--response-timeout': parsed.responseTimeout = parseIntegerArg(key, value, 1); break;
				case '--first-response-timeout': parsed.firstResponseTimeout = parseIntegerArg(key, value, 1); break;
				case '--settle-ms': parsed.settleMs = parseIntegerArg(key, value, 0); break;
				case '--workspace': parsed.workspace = path.resolve(value); break;
				case '--output': parsed.outputDir = value; break;
				case '--user-data-dir': parsed.userDataDir = value; break;
				case '--seed-user-data-dir': parsed.seedUserDataDir = value; break;
				case '--extensions-dir': parsed.extensionDir = value; break;
				default: throw new Error(`Unknown argument: ${key}`);
				consoleObservableLogger.debug(`>>> Entering readArgValue(args=${args},index=${index},flag=${flag})`);
				consoleObservableLogger.debug(`<<< Exiting readArgValue(args=${args},index=${index},flag=${flag})`);
			}
		} else {
			throw new Error(`Unexpected positional argument: ${arg}`);
		}
	}

	consoleObservableLogger.debug(`<<< Exiting parseArgs(args=${args})`);
	return parsed;
}

function addHeapSnapshotLabels(opts: Options, value: string): void {
	consoleObservableLogger.debug(`>>> Entering addHeapSnapshotLabels(opts=${opts},value=${value})`);
	opts.heapSnapshotLabels ??= new Set();
	for (const label of value.split(',')) {
		const trimmedLabel = label.trim();
		consoleObservableLogger.debug(`addHeapSnapshotLabels(opts=${opts},value=${value}): trimmedLabel → ${trimmedLabel}`);
		if (trimmedLabel) {
			opts.heapSnapshotLabels.add(trimmedLabel);
		}
	}
	consoleObservableLogger.debug(`<<< Exiting addHeapSnapshotLabels(opts=${opts},value=${value})`);
}

function splitArg(arg: string): [string, string | undefined] {
	consoleObservableLogger.debug(`>>> Entering splitArg(arg=${arg})`);
	const index = arg.indexOf('=');
	consoleObservableLogger.debug(`<<< Exiting splitArg(arg=${arg})`);
	return index === -1 ? [arg, undefined] : [arg.slice(0, index), arg.slice(index + 1)];
}

function readArgValue(args: string[], index: number, flag: string): string {
	consoleObservableLogger.debug(`>>> Entering readArgValue(args=${args},index=${index},flag=${flag})`);
	const value = args[index];
	if (typeof value !== 'string') {
	consoleObservableLogger.debug(`<<< Exiting readArgValue(args=${args},index=${index},flag=${flag})`);
		throw new Error(`Missing value for ${flag}`);
	}
	return value;
}

function parseIntegerArg(flag: string, value: string, min: number): number {
	consoleObservableLogger.debug(`>>> Entering parseIntegerArg(flag=${flag},value=${value},min=${min})`);
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < min) {
		consoleObservableLogger.debug(`parseIntegerArg(flag=${flag},value=${value},min=${min}): parsed → ${parsed}`);
	consoleObservableLogger.debug(`<<< Exiting parseIntegerArg(flag=${flag},value=${value},min=${min})`);
		throw new Error(`${flag} must be an integer greater than or equal to ${min}. Got: ${value}`);
	}
	return parsed;
}

function printHelp(): void {
	consoleObservableLogger.debug('>>> Entering printHelp()');
	console.log([
		'Usage: node .github/skills/auto-perf-optimize/scripts/chat-session-switch-smoke.mts [options]',
		'',
		'Creates multiple Chat sessions with different content types, then repeatedly',
		'switches between them via the sessions list to verify no memory leaks.',
		'',
		'Options:',
		'  --workspace <path>              Workspace to open. Default: repo root',
		'  --output <path>                 Output folder. Default: .build/chat-session-switch-smoke/<timestamp>',
		'  --port <number>                 Remote debugging port. Default: 9224',
		'  --switch-iterations <number>    Number of full switch cycles. Default: 5',
		'  --no-heap-snapshots             Only record small heap-size metrics',
		'  --heap-snapshot-label <label>   Only snapshot matching sample labels. Repeatable or comma-separated',
		'  --reuse                         Attach to an already-running --enable-smoke-test-driver window',
		'  --skip-prelaunch                Set VSCODE_SKIP_PRELAUNCH=1',
		'  --temporary-user-data           Use an output-local clean user-data-dir',
		'  --seed-user-data-dir <path>     Copy a logged-in profile into a fresh target user-data-dir before launch',
		'  --keep-open                     Leave launched Code open',
		'  --verbose                       Show Code stdout/stderr',
		'',
		'Example:',
		'  node .github/skills/auto-perf-optimize/scripts/chat-session-switch-smoke.mts --switch-iterations 3 --no-heap-snapshots',
	].join('\n'));
	consoleObservableLogger.debug('<<< Exiting printHelp()');
}
