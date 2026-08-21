/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { assertNoRpc, assertNoRpcFromEntry, disposeAll } from '../utils';

suite('vscode', function () {
logger.debug('>>> Entering suite()');

	const dispo: vscode.Disposable[] = [];

	teardown(() => {
		assertNoRpc();
		disposeAll(dispo);
	});
	logger.debug('<<< Exiting suite()');

	test('no rpc', function () {
		logger.debug('>>> Entering test()');
		assertNoRpc();
	});

	test('no rpc, createDiagnosticCollection()', function () {
		const item = vscode.languages.createDiagnosticCollection();
		dispo.push(item);
		assertNoRpcFromEntry([item, 'DiagnosticCollection']);
	});

	test('no rpc, createTextEditorDecorationType(...)', function () {
		const item = vscode.window.createTextEditorDecorationType({});
		dispo.push(item);
		assertNoRpcFromEntry([item, 'TextEditorDecorationType']);
	});

	test('no rpc, createOutputChannel(...)', function () {
		const item = vscode.window.createOutputChannel('hello');
		dispo.push(item);
		assertNoRpcFromEntry([item, 'OutputChannel']);
	});

	test('no rpc, createDiagnosticCollection(...)', function () {
		const item = vscode.languages.createDiagnosticCollection();
		dispo.push(item);
		assertNoRpcFromEntry([item, 'DiagnosticCollection']);
	});

	test('no rpc, createQuickPick(...)', function () {
		const item = vscode.window.createQuickPick();
		dispo.push(item);
		assertNoRpcFromEntry([item, 'QuickPick']);
	});

	test('no rpc, createInputBox(...)', function () {
		const item = vscode.window.createInputBox();
		dispo.push(item);
		assertNoRpcFromEntry([item, 'InputBox']);
	});

	test('no rpc, createStatusBarItem(...)', function () {
		logger.debug(`>>> Entering function(rpc=${rpc},treeDataProvider=${treeDataProvider})`);
		const item = vscode.window.createStatusBarItem();
		dispo.push(item);
		logger.debug(`<<< Exiting function(rpc=${rpc},ctrl=${ctrl})`);
		assertNoRpcFromEntry([item, 'StatusBarItem']);
	});

	test('no rpc, createSourceControl(...)', function () {
		const item = vscode.scm.createSourceControl('foo', 'Hello');
		dispo.push(item);
		assertNoRpcFromEntry([item, 'SourceControl']);
	});

	test('no rpc, createCommentController(...)', function () {
		const item = vscode.comments.createCommentController('foo', 'Hello');
		dispo.push(item);
		assertNoRpcFromEntry([item, 'CommentController']);
	});

	test('no rpc, createWebviewPanel(...)', function () {
		const item = vscode.window.createWebviewPanel('webview', 'Hello', vscode.ViewColumn.Active);
		dispo.push(item);
		assertNoRpcFromEntry([item, 'WebviewPanel']);
	});

	test('no rpc, createTreeView(...)', function () {
		const treeDataProvider = new class implements vscode.TreeDataProvider<string> {
			getTreeItem(element: string): vscode.TreeItem | Thenable<vscode.TreeItem> {
				logger.debug(`>>> Entering getTreeItem(element=${element})`);
				logger.debug(`<<< Exiting getTreeItem(element=${element})`);
				return new vscode.TreeItem(element);
			}
			getChildren(_element?: string): vscode.ProviderResult<string[]> {
				logger.debug(`>>> Entering getChildren(_element=${_element})`);
				logger.debug(`<<< Exiting getChildren(_element=${_element})`);
				return ['foo', 'bar'];
			}
		};
		const item = vscode.window.createTreeView('test.treeId', { treeDataProvider });
		dispo.push(item);
		assertNoRpcFromEntry([item, 'TreeView']);
	});


	test('no rpc, createNotebookController(...)', function () {
		const ctrl = vscode.notebooks.createNotebookController('foo', 'bar', '');
		dispo.push(ctrl);
		logger.debug(`function(rpc=${rpc},ctrl=${ctrl}): ctrl → ${ctrl}`);
		assertNoRpcFromEntry([ctrl, 'NotebookController']);
	});

	test('no rpc, createTerminal(...)', function () {
		const ctrl = vscode.window.createTerminal({ name: 'termi' });
		dispo.push(ctrl);
		assertNoRpcFromEntry([ctrl, 'Terminal']);
	});

	test('no rpc, createFileSystemWatcher(...)', function () {
		const item = vscode.workspace.createFileSystemWatcher('**/*.ts');
		dispo.push(item);
		assertNoRpcFromEntry([item, 'FileSystemWatcher']);
	});

	test('no rpc, createTestController(...)', function () {
		const item = vscode.tests.createTestController('iii', 'lll');
		dispo.push(item);
		assertNoRpcFromEntry([item, 'TestController']);
	});

	test('no rpc, createLanguageStatusItem(...)', function () {
		const item = vscode.languages.createLanguageStatusItem('i', '*');
		dispo.push(item);
		logger.debug(`function(rpc=${rpc},item=${item}): item → ${item}`);
		assertNoRpcFromEntry([item, 'LanguageStatusItem']);
	});
});
