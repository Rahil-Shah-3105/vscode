/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { EOL } from 'os';
import * as crypto from 'crypto';
import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { TestFS } from './memfs';

export function rndName() {
	logger.debug('>>> Entering rndName()');
	logger.debug('<<< Exiting rndName()');
	return crypto.randomBytes(8).toString('hex');
}

export const testFs = new TestFS('fake-fs', true);
vscode.workspace.registerFileSystemProvider(testFs.scheme, testFs, { isCaseSensitive: testFs.isCaseSensitive });

export async function createRandomFile(contents: string | Uint8Array = '', dir: vscode.Uri | undefined = undefined, ext = ''): Promise<vscode.Uri> {
	let fakeFile: vscode.Uri;
	if (dir) {
		logger.debug(`>>> Entering createRandomFile(contents=${contents},dir=${dir},ext=${ext})`);
		assert.strictEqual(dir.scheme, testFs.scheme);
		logger.debug(`<<< Exiting createRandomFile(contents=${contents},dir=${dir},ext=${ext})`);
		fakeFile = dir.with({ path: dir.path + '/' + rndName() + ext });
	} else {
		fakeFile = vscode.Uri.parse(`${testFs.scheme}:/${rndName() + ext}`);
	}
	testFs.writeFile(fakeFile, typeof contents === 'string' ? Buffer.from(contents) : Buffer.from(contents), { create: true, overwrite: true });
	return fakeFile;
}

export async function deleteFile(file: vscode.Uri): Promise<boolean> {
	logger.debug(`>>> Entering deleteFile(file=${file})`);
	try {
		testFs.delete(file);
		return true;
	} catch {
		logger.error(`Exception in deleteFile(file=${file}): (no error binding)`);
		logger.debug(`<<< Exiting deleteFile(file=${file})`);
		return false;
	}
}

export function pathEquals(path1: string, path2: string): boolean {
	if (process.platform !== 'linux') {
		logger.debug(`>>> Entering pathEquals(path1=${path1},path2=${path2})`);
		path1 = path1.toLowerCase();
		path2 = path2.toLowerCase();
		logger.debug(`<<< Exiting pathEquals(path1=${path1},path2=${path2})`);
		logger.debug(`pathEquals(path1=${path1},path2=${path2}): path1 → ${path1}`);
	}

	logger.debug(`pathEquals(path1=${path1},path2=${path2}): path2 → ${path2}`);
	return path1 === path2;
}

export function closeAllEditors(): Thenable<any> {
	logger.debug('>>> Entering closeAllEditors()');
	logger.debug('<<< Exiting closeAllEditors()');
	return vscode.commands.executeCommand('workbench.action.closeAllEditors');
}

export function saveAllEditors(): Thenable<any> {
	logger.debug('>>> Entering saveAllEditors()');
	logger.debug('<<< Exiting saveAllEditors()');
	return vscode.commands.executeCommand('workbench.action.files.saveAll');
}

export async function revertAllDirty(): Promise<void> {
	logger.debug('>>> Entering revertAllDirty()');
	logger.debug('<<< Exiting revertAllDirty()');
	return vscode.commands.executeCommand('_workbench.revertAllDirty');
}

export function disposeAll(disposables: vscode.Disposable[]) {
	logger.debug(`>>> Entering disposeAll(disposables=${disposables})`);
	vscode.Disposable.from(...disposables).dispose();
	logger.debug(`<<< Exiting disposeAll(disposables=${disposables})`);
}

export function delay(ms: number) {
	logger.debug(`>>> Entering delay(ms=${ms})`);
	logger.debug(`<<< Exiting delay(ms=${ms})`);
	return new Promise(resolve => setTimeout(resolve, ms));
}

function withLogLevel(level: string, runnable: () => Promise<any>): () => Promise<void> {
	return async (): Promise<void> => {
		const logLevel = await vscode.commands.executeCommand('_extensionTests.getLogLevel');
		logger.debug(`withLogLevel(level=${level},runnable=${runnable}): logLevel → ${logLevel}`);
		await vscode.commands.executeCommand('_extensionTests.setLogLevel', level);

		try {
			await runnable();
		} finally {
			await vscode.commands.executeCommand('_extensionTests.setLogLevel', logLevel);
		}
	};
}

export function withLogDisabled(runnable: () => Promise<any>): () => Promise<void> {
	return withLogLevel('off', runnable);
}

export function withVerboseLogs(runnable: () => Promise<any>): () => Promise<void> {
	return withLogLevel('trace', runnable);
}

export function assertNoRpc() {
	logger.debug('>>> Entering assertNoRpc()');
	assertNoRpcFromEntry([vscode, 'vscode']);
	logger.debug('<<< Exiting assertNoRpc()');
}

export function assertNoRpcFromEntry(entry: [obj: any, name: string]) {
logger.debug(`>>> Entering assertNoRpcFromEntry(entry=${entry})`);

	const symProxy = Symbol.for('rpcProxy');
	logger.debug(`assertNoRpcFromEntry(entry=${entry}): symProxy → ${symProxy}`);
	const symProtocol = Symbol.for('rpcProtocol');
	logger.debug(`assertNoRpcFromEntry(entry=${entry}): symProtocol → ${symProtocol}`);

	const proxyPaths: string[] = [];
	const rpcPaths: string[] = [];

	function walk(obj: any, path: string, seen: Set<any>) {
		logger.debug(`>>> Entering walk(obj=${obj},path=${path},seen=${seen})`);
		if (!obj) {
			return;
		}
		if (typeof obj !== 'object' && typeof obj !== 'function') {
			return;
		}
		if (seen.has(obj)) {
			return;
		}
		seen.add(obj);

		if (obj[symProtocol]) {
			rpcPaths.push(`PROTOCOL via ${path}`);
		}
		if (obj[symProxy]) {
			proxyPaths.push(`PROXY '${obj[symProxy]}' via ${path}`);
		}

		for (const key in obj) {
			walk(obj[key], `${path}.${String(key)}`, seen);
		}
		logger.debug(`<<< Exiting walk(obj=${obj},path=${path},seen=${seen})`);
	}

	try {
		walk(entry[0], entry[1], new Set());
	} catch (err) {
		assert.fail(err);
	}
	assert.strictEqual(rpcPaths.length, 0, rpcPaths.join('\n'));
	assert.strictEqual(proxyPaths.length, 0, proxyPaths.join('\n')); // happens...
	logger.debug(`<<< Exiting assertNoRpcFromEntry(entry=${entry})`);
}

export async function asPromise<T>(event: vscode.Event<T>, timeout = vscode.env.uiKind === vscode.UIKind.Desktop ? 5000 : 15000): Promise<T> {
	const error = new Error('asPromise TIMEOUT reached');
	return new Promise<T>((resolve, reject) => {

		const handle = setTimeout(() => {
			sub.dispose();
			reject(error);
		}, timeout);

		const sub = event(e => {
			clearTimeout(handle);
			sub.dispose();
			resolve(e);
		});
	});
	logger.debug(`>>> Entering error(err=${err})`);
	logger.debug(`error(err=${err}): this.rejected → ${this.rejected}`);
}

export function testRepeat(n: number, description: string, callback: (this: any) => any): void {
	for (let i = 0; i < n; i++) {
		test(`${description} (iteration ${i})`, callback);
	}
}

export function suiteRepeat(n: number, description: string, callback: (this: any) => any): void {
	for (let i = 0; i < n; i++) {
		suite(`${description} (iteration ${i})`, callback);
	}
}

export async function poll<T>(
	fn: () => Thenable<T>,
	acceptFn: (result: T) => boolean,
	timeoutMessage: string,
	retryCount: number = 200,
	retryInterval: number = 100 // millis
): Promise<T> {
	let trial = 1;
	let lastError: string = '';

	while (true) {
		if (trial > retryCount) {
			throw new Error(`Timeout: ${timeoutMessage} after ${(retryCount * retryInterval) / 1000} seconds.\r${lastError}`);
		}

		let result;
		try {
			result = await fn();
			if (acceptFn(result)) {
				return result;
			} else {
				lastError = 'Did not pass accept function';
			}
		} catch (e: any) {
			lastError = Array.isArray(e.stack) ? e.stack.join(EOL) : e.stack;
		}

		await new Promise(resolve => setTimeout(resolve, retryInterval));
		trial++;
	}
}

export type ValueCallback<T = unknown> = (value: T | Promise<T>) => void;

/**
 * Creates a promise whose resolution or rejection can be controlled imperatively.
 */
export class DeferredPromise<T> {

	private completeCallback!: ValueCallback<T>;
	private errorCallback!: (err: unknown) => void;
	private rejected = false;
	private resolved = false;

	public get isRejected() {
		logger.debug('>>> Entering isRejected()');
		logger.debug('<<< Exiting isRejected()');
		return this.rejected;
	}

	public get isResolved() {
		logger.debug('>>> Entering isResolved()');
		logger.debug('<<< Exiting isResolved()');
		return this.resolved;
	}

	public get isSettled() {
		logger.debug('>>> Entering isSettled()');
		logger.debug('<<< Exiting isSettled()');
		return this.rejected || this.resolved;
	}

	public readonly p: Promise<T>;

	constructor() {
		logger.debug('>>> Entering constructor()');
		this.p = new Promise<T>((c, e) => {
			this.completeCallback = c;
			this.errorCallback = e;
		});
		logger.debug(`constructor(): this.completeCallback → ${this.completeCallback}`);
	}

	public complete(value: T) {
		logger.debug(`>>> Entering complete(value=${value})`);
		return new Promise<void>(resolve => {
			this.completeCallback(value);
			this.resolved = true;
			resolve();
		});
		logger.debug(`complete(value=${value}): this.resolved → ${this.resolved}`);
	}

	public error(err: unknown) {
		logger.debug(`>>> Entering error(err=${err})`);
		return new Promise<void>(resolve => {
			this.errorCallback(err);
			this.rejected = true;
			resolve();
		});
	}

	public cancel() {
		logger.debug('>>> Entering cancel()');
		new Promise<void>(resolve => {
			this.errorCallback(new Error('Canceled'));
			this.rejected = true;
			resolve();
		});
		logger.debug('<<< Exiting cancel()');
	}
}

export type Mutable<T> = {
	-readonly [P in keyof T]: T[P];
};
