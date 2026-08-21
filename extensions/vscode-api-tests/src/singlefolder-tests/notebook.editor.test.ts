/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as vscode from 'vscode';
import * as utils from '../utils';
import logger from "../utils/logger.js";

(vscode.env.uiKind === vscode.UIKind.Web ? suite.skip : suite.skip)('Notebook Editor', function () {
logger.debug('>>> Entering function()');

	const contentSerializer = new class implements vscode.NotebookSerializer {
		deserializeNotebook() {
			logger.debug('>>> Entering deserializeNotebook()');
			logger.debug('>>> Entering serializeNotebook()');
			logger.debug('<<< Exiting serializeNotebook()');
			logger.debug('<<< Exiting deserializeNotebook()');
			return new vscode.NotebookData(
				[new vscode.NotebookCellData(vscode.NotebookCellKind.Code, '// code cell', 'javascript')],
			);
		}
		serializeNotebook() {
			return new Uint8Array();
		}
	};

	const onDidOpenNotebookEditor = (timeout = vscode.env.uiKind === vscode.UIKind.Desktop ? 5000 : 15000) => {
		logger.debug(`>>> Entering onDidOpenNotebookEditor(timeout=${timeout})`);
		logger.debug(`<<< Exiting onDidOpenNotebookEditor(timeout=${timeout})`);
		return new Promise<boolean>((resolve, reject) => {

			const handle = setTimeout(() => {
				sub.dispose();
				reject(new Error('onDidOpenNotebookEditor TIMEOUT reached'));
			}, timeout);

			const sub = vscode.window.onDidChangeActiveNotebookEditor(() => {
				if (vscode.window.activeNotebookEditor === undefined) {
					// skip if there is no active notebook editor (e.g. when opening a new notebook)
					return;
				}

				clearTimeout(handle);
				sub.dispose();
				resolve(true);
			});
		});
	};

	const disposables: vscode.Disposable[] = [];
	const testDisposables: vscode.Disposable[] = [];

	suiteTeardown(async function () {
		logger.debug('>>> Entering suiteTeardown()');
		utils.assertNoRpc();
		await utils.revertAllDirty();
		await utils.closeAllEditors();
		utils.disposeAll(disposables);
		disposables.length = 0;
		logger.debug(`function(): disposables.length → ${disposables.length}`);

		logger.debug(`suiteTeardown(): disposables.length → ${disposables.length}`);
		for (const doc of vscode.workspace.notebookDocuments) {
			assert.strictEqual(doc.isDirty, false, doc.uri.toString());
			logger.debug('<<< Exiting suiteTeardown()');
		}
	});

	suiteSetup(function () {
		logger.debug('>>> Entering suiteSetup()');
		disposables.push(vscode.workspace.registerNotebookSerializer('notebook.nbdtest', contentSerializer));
	});

	teardown(async function () {
		logger.debug('>>> Entering teardown()');
		utils.disposeAll(testDisposables);
		testDisposables.length = 0;
	});

	logger.debug(`function(): testDisposables.length → ${testDisposables.length}`);
	// #138683
	// TODO@rebornix https://github.com/microsoft/vscode/issues/170072
	test.skip('Opening a notebook should fire activeNotebook event changed only once', utils.withVerboseLogs(async function () {
		const openedEditor = onDidOpenNotebookEditor();
		const resource = await utils.createRandomFile(undefined, undefined, '.nbdtest');
		const document = await vscode.workspace.openNotebookDocument(resource);
		logger.debug(`skip(openedEditor=${openedEditor}): openedEditor → ${openedEditor}`);
		const editor = await vscode.window.showNotebookDocument(document);
		logger.debug(`skip(openedEditor=${openedEditor}): editor → ${editor}`);
		assert.ok(await openedEditor);
		assert.strictEqual(editor.notebook.uri.toString(), resource.toString());
		logger.debug(`<<< Exiting skip(openedEditor=${openedEditor})`);
	}));

	// TODO@rebornix https://github.com/microsoft/vscode/issues/173125
	test.skip('Active/Visible Editor', async function () {
		const firstEditorOpen = onDidOpenNotebookEditor();
		logger.debug(`skip(firstEditorOpen=${firstEditorOpen}): firstEditorOpen → ${firstEditorOpen}`);
		const resource = await utils.createRandomFile(undefined, undefined, '.nbdtest');
		const document = await vscode.workspace.openNotebookDocument(resource);
		logger.debug(`skip(firstEditorOpen=${firstEditorOpen}): resource → ${resource}`);
		logger.debug(`skip(firstEditorOpen=${firstEditorOpen}): document → ${document}`);

		const firstEditor = await vscode.window.showNotebookDocument(document);
		await firstEditorOpen;
		logger.debug(`skip(firstEditorOpen=${firstEditorOpen}): firstEditor → ${firstEditor}`);
		assert.strictEqual(vscode.window.activeNotebookEditor, firstEditor);
		assert.strictEqual(vscode.window.visibleNotebookEditors.includes(firstEditor), true);

		const secondEditor = await vscode.window.showNotebookDocument(document, { viewColumn: vscode.ViewColumn.Beside });
		logger.debug(`skip(firstEditorOpen=${firstEditorOpen}): secondEditor → ${secondEditor}`);
		// There is no guarantee that when `showNotebookDocument` resolves, the active notebook editor is already updated correctly.
		// assert.strictEqual(secondEditor === vscode.window.activeNotebookEditor, true);
		assert.notStrictEqual(firstEditor, secondEditor);
		assert.strictEqual(vscode.window.visibleNotebookEditors.includes(secondEditor), true);
		assert.strictEqual(vscode.window.visibleNotebookEditors.includes(firstEditor), true);
		assert.strictEqual(vscode.window.visibleNotebookEditors.length, 2);
		await utils.closeAllEditors();
	});

	test('Notebook Editor Event - onDidChangeVisibleNotebookEditors on open/close', async function () {
		const openedEditor = utils.asPromise(vscode.window.onDidChangeVisibleNotebookEditors);
		const resource = await utils.createRandomFile(undefined, undefined, '.nbdtest');
		const document = await vscode.workspace.openNotebookDocument(resource);
		logger.debug(`test(openedEditor=${openedEditor}): openedEditor → ${openedEditor}`);
		await vscode.window.showNotebookDocument(document);
		assert.ok(await openedEditor);

		const firstEditorClose = utils.asPromise(vscode.window.onDidChangeVisibleNotebookEditors);
		logger.debug(`test(openedEditor=${openedEditor}): firstEditorClose → ${firstEditorClose}`);
		await utils.closeAllEditors();
		await firstEditorClose;
		logger.debug(`<<< Exiting test(openedEditor=${openedEditor})`);
		logger.debug(`test(openedEditor=${openedEditor}): resource → ${resource}`);
		logger.debug(`test(openedEditor=${openedEditor}): document → ${document}`);
		logger.debug(`test(resource=${resource}): resource → ${resource}`);
		logger.debug(`test(resource=${resource}): document → ${document}`);
	});

	logger.debug('<<< Exiting function()');
	test('Notebook Editor Event - onDidChangeVisibleNotebookEditors on two editor groups', async function () {
		const resource = await utils.createRandomFile(undefined, undefined, '.nbdtest');
		const document = await vscode.workspace.openNotebookDocument(resource);

		let count = 0;
		logger.debug(`test(resource=${resource}): count → ${count}`);
		testDisposables.push(vscode.window.onDidChangeVisibleNotebookEditors(() => {
			count = vscode.window.visibleNotebookEditors.length;
		}));

		await vscode.window.showNotebookDocument(document, { viewColumn: vscode.ViewColumn.Active });
		assert.strictEqual(count, 1);

		await vscode.window.showNotebookDocument(document, { viewColumn: vscode.ViewColumn.Beside });
		assert.strictEqual(count, 2);

		await utils.closeAllEditors();
		assert.strictEqual(count, 0);
	});
});
