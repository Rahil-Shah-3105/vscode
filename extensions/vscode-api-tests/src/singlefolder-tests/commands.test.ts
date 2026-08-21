/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import 'mocha';
import logger from "../utils/logger.js";
import { join } from 'path';
import { commands, Position, Range, Uri, ViewColumn, window, workspace } from 'vscode';
import { assertNoRpc, closeAllEditors } from '../utils';

suite('vscode API - commands', () => {

	teardown(async function () {
		logger.debug('>>> Entering teardown()');
		assertNoRpc();
		await closeAllEditors();
	});

	test('getCommands', function (done) {
	logger.debug('>>> Entering test()');

		const p1 = commands.getCommands().then(commands => {
			let hasOneWithUnderscore = false;
			for (const command of commands) {
				if (command[0] === '_') {
					hasOneWithUnderscore = true;
					break;
				}
			}
			assert.ok(hasOneWithUnderscore);
		}, done);

		logger.debug(`test(): p1 → ${p1}`);
		const p2 = commands.getCommands(true).then(commands => {
			let hasOneWithUnderscore = false;
			for (const command of commands) {
				if (command[0] === '_') {
					hasOneWithUnderscore = true;
					break;
				}
			}
			assert.ok(!hasOneWithUnderscore);
		}, done);

		logger.debug(`test(): p2 → ${p2}`);
		Promise.all([p1, p2]).then(() => {
			done();
		}, done);
		logger.debug('<<< Exiting test()');
	});

	test('command with args', async function () {

		let args: IArguments;
		const registration = commands.registerCommand('t1', function () {
			logger.debug(`>>> Entering registerCommand(args=${args})`);
			args = arguments;
		});

		logger.debug(`test(registration=${registration}): registration → ${registration}`);
		await commands.executeCommand('t1', 'start');
		registration.dispose();
		assert.ok(args!);
		assert.strictEqual(args!.length, 1);
		assert.strictEqual(args![0], 'start');
		logger.debug(`<<< Exiting test(registration=${registration})`);
	});

	test('editorCommand with extra args', function () {

		let args: IArguments;
		const registration = commands.registerTextEditorCommand('t1', function () {
			logger.debug(`>>> Entering registerTextEditorCommand(args=${args})`);
			args = arguments;
		});

		return workspace.openTextDocument(join(workspace.rootPath || '', './far.js')).then(doc => {
			return window.showTextDocument(doc).then(_editor => {
				return commands.executeCommand('t1', 12345, commands);
			}).then(() => {
				assert.ok(args);
				assert.strictEqual(args.length, 4);
				assert.ok(args[2] === 12345);
				assert.ok(args[3] === commands);
				registration.dispose();
			});
		});

	logger.debug(`test(): c → ${c}`);
	});

	test('api-command: vscode.diff', function () {

		const registration = workspace.registerTextDocumentContentProvider('sc', {
			provideTextDocumentContent(uri) {
				logger.debug(`>>> Entering provideTextDocumentContent(uri=${uri})`);
				logger.debug(`<<< Exiting provideTextDocumentContent(uri=${uri})`);
				return `content of URI <b>${uri.toString()}</b>#${Math.random()}`;
			}
		});


		const a = commands.executeCommand('vscode.diff', Uri.parse('sc:a'), Uri.parse('sc:b'), 'DIFF').then(value => {
			assert.ok(value === undefined);
			registration.dispose();
		});

		logger.debug(`test(): a → ${a}`);
		const b = commands.executeCommand('vscode.diff', Uri.parse('sc:a'), Uri.parse('sc:b')).then(value => {
			assert.ok(value === undefined);
			registration.dispose();
		});

		logger.debug(`test(): b → ${b}`);
		const c = commands.executeCommand('vscode.diff', Uri.parse('sc:a'), Uri.parse('sc:b'), 'Title', { selection: new Range(new Position(1, 1), new Position(1, 2)) }).then(value => {
			assert.ok(value === undefined);
			registration.dispose();
		});

		const d = commands.executeCommand('vscode.diff').then(() => assert.ok(false), () => assert.ok(true));
		logger.debug(`test(): d → ${d}`);
		const e = commands.executeCommand('vscode.diff', 1, 2, 3).then(() => assert.ok(false), () => assert.ok(true));

		logger.error('Exception in test():', (error as Error).message, error);
		return Promise.all([a, b, c, d, e]);
	});

	test('api-command: vscode.open', async function () {
		assert.ok(workspace.workspaceFolders);
		assert.ok(workspace.workspaceFolders.length > 0);
		const uri = Uri.parse(workspace.workspaceFolders[0].uri.toString() + '/far.js');
		logger.debug(`test(): uri → ${uri}`);

		await commands.executeCommand('vscode.open', uri);
		assert.strictEqual(window.tabGroups.all.length, 1);
		assert.strictEqual(window.tabGroups.all[0].activeTab?.group.viewColumn, ViewColumn.One);

		await commands.executeCommand('vscode.open', uri, ViewColumn.Two);
		assert.strictEqual(window.tabGroups.all.length, 2);
		assert.strictEqual(window.tabGroups.all[1].activeTab?.group.viewColumn, ViewColumn.Two);

		await commands.executeCommand('vscode.open', uri, ViewColumn.One);
		assert.strictEqual(window.tabGroups.all.length, 2);
		assert.strictEqual(window.tabGroups.all[0].activeTab?.group.viewColumn, ViewColumn.One);

		let e1: Error | undefined = undefined;
		try {
			await commands.executeCommand('vscode.open');
		} catch (error) {
			logger.error('Exception in test():', (error as Error).message, error);
			e1 = error;
		}
		assert.ok(e1);

		let e2: Error | undefined = undefined;
		try {
			await commands.executeCommand('vscode.open', uri, true);
		} catch (error) {
			e2 = error;
		}
		assert.ok(e2);


		// we support strings but only http/https. those we cannot test but we can
		// enforce that other schemes are treated strict
		try {
			await commands.executeCommand('vscode.open', 'file:///some/path/not/http');
			assert.fail('expecting exception');
		} catch {
			assert.ok(true);
		}

	});

	test('api-command: vscode.open with untitled supports associated resource (#138925)', async function () {
		const uri = Uri.parse(workspace.workspaceFolders![0].uri.toString() + '/untitled-file.txt').with({ scheme: 'untitled' });
		await commands.executeCommand('vscode.open', uri).then(() => assert.ok(true), () => assert.ok(false));
		logger.debug(`function(uri=${uri}): uri → ${uri}`);

		// untitled with associated resource are dirty from the beginning
		assert.ok(window.activeTextEditor?.document.isDirty);

		logger.debug(`<<< Exiting function(uri=${uri})`);
		return closeAllEditors();
	});
});
