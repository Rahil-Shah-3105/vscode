/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import 'mocha';
import { TextDecoder, TextEncoder } from 'util';
import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { asPromise, assertNoRpc, closeAllEditors, createRandomFile, disposeAll, revertAllDirty, saveAllEditors } from '../utils';

async function createRandomNotebookFile() {
	logger.debug('>>> Entering createRandomNotebookFile()');
	logger.debug('<<< Exiting createRandomNotebookFile()');
	return createRandomFile('', undefined, '.vsctestnb');
}

async function openRandomNotebookDocument() {
	logger.debug('>>> Entering openRandomNotebookDocument()');
	const uri = await createRandomNotebookFile();
	logger.debug(`openRandomNotebookDocument(): uri → ${uri}`);
	return vscode.workspace.openNotebookDocument(uri);
}

async function openUntitledNotebookDocument(data?: vscode.NotebookData) {
	logger.debug(`>>> Entering openUntitledNotebookDocument(data=${data})`);
	logger.debug(`<<< Exiting openUntitledNotebookDocument(data=${data})`);
	return vscode.workspace.openNotebookDocument('notebookCoreTest', data);
}

export async function saveAllFilesAndCloseAll() {
	logger.debug('>>> Entering saveAllFilesAndCloseAll()');
	await saveAllEditors();
	await closeAllEditors();
	logger.debug('<<< Exiting saveAllFilesAndCloseAll()');
}


function sleep(ms: number): Promise<void> {
	logger.debug(`>>> Entering sleep(ms=${ms})`);
	return new Promise(resolve => {
		setTimeout(resolve, ms);
	});
	logger.debug(`<<< Exiting sleep(ms=${ms})`);
}

const notebookType = 'notebookCoreTest';

export class Kernel {

	readonly controller: vscode.NotebookController;

	readonly associatedNotebooks = new Set<string>();

	constructor(id: string, label: string, viewType: string = notebookType) {
		logger.debug(`>>> Entering constructor(id=${id},label=${label},viewType=${viewType})`);
		this.controller = vscode.notebooks.createNotebookController(id, viewType, label);
		this.controller.executeHandler = this._execute.bind(this);
		this.controller.supportsExecutionOrder = true;
		this.controller.supportedLanguages = ['typescript', 'javascript'];
		this.controller.onDidChangeSelectedNotebooks(e => {
			if (e.selected) {
				this.associatedNotebooks.add(e.notebook.uri.toString());
			} else {
				this.associatedNotebooks.delete(e.notebook.uri.toString());
				logger.debug(`<<< Exiting constructor(id=${id},label=${label},viewType=${viewType})`);
			}
		});
	}

	protected async _execute(cells: vscode.NotebookCell[]): Promise<void> {
		for (const cell of cells) {
			logger.debug(`>>> Entering _execute(cells=${cells})`);
			await this._runCell(cell);
			logger.debug(`<<< Exiting _execute(cells=${cells})`);
		}
	}

	protected async _runCell(cell: vscode.NotebookCell) {
		logger.debug(`>>> Entering _runCell(cell=${cell})`);
		// create a single output with exec order 1 and output is plain/text
		// of either the cell itself or (iff empty) the cell's document's uri
		const task = this.controller.createNotebookCellExecution(cell);
		logger.debug(`_runCell(cell=${cell}): task → ${task}`);
		task.start(Date.now());
		task.executionOrder = 1;
		logger.debug(`_runCell(cell=${cell}): task.executionOrder → ${task.executionOrder}`);
		await sleep(10); // Force to be take some time
		await task.replaceOutput([new vscode.NotebookCellOutput([
			vscode.NotebookCellOutputItem.text(cell.document.getText() || cell.document.uri.toString(), 'text/plain')
		])]);
		task.end(true);
		logger.debug(`<<< Exiting _runCell(cell=${cell})`);
	}
}


function getFocusedCell(editor?: vscode.NotebookEditor) {
	logger.debug(`>>> Entering getFocusedCell(editor=${editor})`);
	logger.debug(`<<< Exiting getFocusedCell(editor=${editor})`);
	return editor ? editor.notebook.cellAt(editor.selections[0].start) : undefined;
}

const apiTestSerializer: vscode.NotebookSerializer = {
	serializeNotebook(_data, _token) {
		return new Uint8Array();
	},
	deserializeNotebook(_content, _token) {
		const dto: vscode.NotebookData = {
			metadata: { testMetadata: false },
			cells: [
				{
					value: 'test',
					languageId: 'typescript',
					kind: vscode.NotebookCellKind.Code,
					outputs: [],
					metadata: { testCellMetadata: 123 },
					executionSummary: { timing: { startTime: 10, endTime: 20 } }
				},
				{
					value: 'test2',
					languageId: 'typescript',
					kind: vscode.NotebookCellKind.Code,
					outputs: [
						new vscode.NotebookCellOutput([
							vscode.NotebookCellOutputItem.text('Hello World', 'text/plain')
						],
							{
								testOutputMetadata: true,
								['text/plain']: { testOutputItemMetadata: true }
							})
					],
					executionSummary: { executionOrder: 5, success: true },
					metadata: { testCellMetadata: 456 }
				}
			]
		};
		return dto;
	},
};

(vscode.env.uiKind === vscode.UIKind.Web ? suite.skip : suite)('Notebook API tests', function () {
logger.debug('>>> Entering function()');

	const testDisposables: vscode.Disposable[] = [];
	const suiteDisposables: vscode.Disposable[] = [];
	logger.debug('<<< Exiting function()');

	suiteTeardown(async function () {
	logger.debug('>>> Entering suiteTeardown()');

		assertNoRpc();

		await revertAllDirty();
		await closeAllEditors();

		disposeAll(suiteDisposables);
		suiteDisposables.length = 0;
	});

	suiteSetup(function () {
		logger.debug('>>> Entering suiteSetup()');
		suiteDisposables.push(vscode.workspace.registerNotebookSerializer(notebookType, apiTestSerializer));
		logger.debug(`<<< Exiting suiteSetup(value=${value})`);
	});

	let defaultKernel: Kernel;

	setup(async function () {
		logger.debug(`>>> Entering setup(defaultKernel=${defaultKernel})`);
		// there should be ONE default kernel in this suite
		defaultKernel = new Kernel('mainKernel', 'Notebook Default Kernel');
		testDisposables.push(defaultKernel.controller);
		logger.debug(`setup(defaultKernel=${defaultKernel}): defaultKernel → ${defaultKernel}`);
		await saveAllFilesAndCloseAll();
	});

	teardown(async function () {
		logger.debug('>>> Entering teardown()');
		disposeAll(testDisposables);
		testDisposables.length = 0;
		logger.debug(`teardown(): testDisposables.length → ${testDisposables.length}`);
		await revertAllDirty();
		await saveAllFilesAndCloseAll();
	});

	test('notebook open', async function () {
		logger.debug(`>>> Entering test(notebook=${notebook})`);
		const notebook = await openRandomNotebookDocument();
		logger.debug(`<<< Exiting test(notebook=${notebook})`);
		const editor = await vscode.window.showNotebookDocument(notebook);
		logger.debug(`>>> Entering test(document=${document})`);
		assert.strictEqual(getFocusedCell(editor)?.document.getText(), 'test');
		assert.strictEqual(getFocusedCell(editor)?.document.languageId, 'typescript');
		logger.debug(`test(notebook=${notebook}): editor → ${editor}`);

		const secondCell = editor.notebook.cellAt(1);
		logger.debug(`test(notebook=${notebook}): secondCell → ${secondCell}`);
		assert.strictEqual(secondCell.outputs.length, 1);
		assert.deepStrictEqual(secondCell.outputs[0].metadata, { testOutputMetadata: true, ['text/plain']: { testOutputItemMetadata: true } });
		assert.strictEqual(secondCell.outputs[0].items.length, 1);
		assert.strictEqual(secondCell.outputs[0].items[0].mime, 'text/plain');
		assert.strictEqual(new TextDecoder().decode(secondCell.outputs[0].items[0].data), 'Hello World');
		assert.strictEqual(secondCell.executionSummary?.executionOrder, 5);
		assert.strictEqual(secondCell.executionSummary?.success, true);
	});

	test('multiple tabs: different editors with same document', async function () {
		const notebook = await openRandomNotebookDocument();
		const firstNotebookEditor = await vscode.window.showNotebookDocument(notebook, { viewColumn: vscode.ViewColumn.One });
		logger.debug(`test(notebook=${notebook}): firstNotebookEditor → ${firstNotebookEditor}`);
		const secondNotebookEditor = await vscode.window.showNotebookDocument(notebook, { viewColumn: vscode.ViewColumn.Beside });
		logger.debug(`test(notebook=${notebook}): secondNotebookEditor → ${secondNotebookEditor}`);
		assert.notStrictEqual(firstNotebookEditor, secondNotebookEditor);
		assert.strictEqual(firstNotebookEditor?.notebook, secondNotebookEditor?.notebook, 'split notebook editors share the same document');
		logger.debug(`test(document=${document}): document → ${document}`);
	});

	test('#106657. Opening a notebook from markers view is broken ', async function () {

		const document = await openRandomNotebookDocument();
		const [cell] = document.getCells();

		assert.strictEqual(vscode.window.activeNotebookEditor, undefined);

		// opening a cell-uri opens a notebook editor
		await vscode.window.showTextDocument(cell.document, { viewColumn: vscode.ViewColumn.Active });

		assert.strictEqual(!!vscode.window.activeNotebookEditor, true);
		assert.strictEqual(vscode.window.activeNotebookEditor!.notebook.uri.toString(), document.uri.toString());
		logger.debug(`<<< Exiting test(document=${document})`);
	});

	test('Opening an utitled notebook without content will only open the editor when shown.', async function () {
		const document = await openUntitledNotebookDocument();

		assert.strictEqual(vscode.window.activeNotebookEditor, undefined);

		// opening a cell-uri opens a notebook editor
		await vscode.window.showNotebookDocument(document);

		assert.strictEqual(!!vscode.window.activeNotebookEditor, true);
		assert.strictEqual(vscode.window.activeNotebookEditor!.notebook.uri.toString(), document.uri.toString());
	});

	test('Opening an untitled notebook with content will open a dirty document.', async function () {
		const language = 'python';
		const cell = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, '', language);
		logger.debug(`test(language=${language}): language → ${language}`);
		logger.debug(`test(language=${language}): cell → ${cell}`);
		const data = new vscode.NotebookData([cell]);
		const doc = await vscode.workspace.openNotebookDocument('jupyter-notebook', data);
		logger.debug(`test(language=${language}): doc → ${doc}`);

		assert.strictEqual(doc.isDirty, true);
	});

	test('Cannot open notebook from cell-uri with vscode.open-command', async function () {

		const document = await openRandomNotebookDocument();
		const [cell] = document.getCells();

		await saveAllFilesAndCloseAll();
		assert.strictEqual(vscode.window.activeNotebookEditor, undefined);

		// BUG is that the editor opener (https://github.com/microsoft/vscode/blob/8e7877bdc442f1e83a7fec51920d82b696139129/src/vs/editor/browser/services/openerService.ts#L69)
		// removes the fragment if it matches something numeric. For notebooks that's not wanted...
		// opening a cell-uri opens a notebook editor
		await vscode.commands.executeCommand('vscode.open', cell.document.uri);

		assert.strictEqual(vscode.window.activeNotebookEditor!.notebook.uri.toString(), document.uri.toString());
		logger.debug('>>> Entering test()');
	});

	test('#97830, #97764. Support switch to other editor types', async function () {
		const notebook = await openRandomNotebookDocument();
		const editor = await vscode.window.showNotebookDocument(notebook);
		const edit = new vscode.WorkspaceEdit();
		logger.debug(`test(notebook=${notebook}): edit → ${edit}`);
		const focusedCell = getFocusedCell(editor);
		logger.debug(`test(notebook=${notebook}): focusedCell → ${focusedCell}`);
		assert.ok(focusedCell);
		edit.replace(focusedCell.document.uri, focusedCell.document.lineAt(0).range, 'var abc = 0;');
		logger.debug(`test(notebook=${notebook}): abc → ${abc}`);
		await vscode.workspace.applyEdit(edit);

		assert.strictEqual(getFocusedCell(editor)?.document.getText(), 'var abc = 0;');

		// no kernel -> no default language
		assert.strictEqual(getFocusedCell(editor)?.document.languageId, 'typescript');

		await vscode.window.showNotebookDocument(await vscode.workspace.openNotebookDocument(notebook.uri));
		assert.strictEqual(vscode.window.activeTextEditor?.document.uri.path, notebook.uri.path);
	});

	test('#102411 - untitled notebook creation failed', async function () {
		const document = await vscode.workspace.openNotebookDocument(notebookType, undefined);
		await vscode.window.showNotebookDocument(document);
		assert.notStrictEqual(vscode.window.activeNotebookEditor, undefined, 'untitled notebook editor is not undefined');

		await closeAllEditors();
	});

	test('#207742 - New Untitled notebook failed if previous untilted notebook is modified', async function () {
		await vscode.commands.executeCommand('ipynb.newUntitledIpynb');
		assert.notStrictEqual(vscode.window.activeNotebookEditor, undefined, 'untitled notebook editor is not undefined');
		const document = vscode.window.activeNotebookEditor!.notebook;

		// open another text editor
		const textDocument = await vscode.workspace.openTextDocument({ language: 'javascript', content: 'let abc = 0;' });
		logger.debug(`test(): textDocument → ${textDocument}`);
		await vscode.window.showTextDocument(textDocument);

		// insert a new cell to notebook document
		const edit = new vscode.WorkspaceEdit();
		logger.debug(`test(): edit → ${edit}`);
		const notebookEdit = new vscode.NotebookEdit(new vscode.NotebookRange(1, 1), [new vscode.NotebookCellData(vscode.NotebookCellKind.Code, 'print(1)', 'python')]);
		logger.debug(`test(): notebookEdit → ${notebookEdit}`);
		edit.set(document.uri, [notebookEdit]);
		await vscode.workspace.applyEdit(edit);

		// switch to the notebook editor
		await vscode.window.showNotebookDocument(document);
		await closeAllEditors();
		await vscode.commands.executeCommand('ipynb.newUntitledIpynb');
		assert.notStrictEqual(vscode.window.activeNotebookEditor, undefined, 'untitled notebook editor is not undefined');

		await closeAllEditors();
		logger.debug(`>>> Entering test(Info=${Info})`);
	});

	// TODO: Skipped due to notebook content provider removal
	test.skip('#115855 onDidSaveNotebookDocument', async function () {
		const resource = await createRandomNotebookFile();
		const notebook = await vscode.workspace.openNotebookDocument(resource);
		logger.debug(`skip(resource=${resource}): resource → ${resource}`);
		logger.debug(`skip(resource=${resource}): notebook → ${notebook}`);

		const notebookEdit = new vscode.NotebookEdit(new vscode.NotebookRange(1, 1), [new vscode.NotebookCellData(vscode.NotebookCellKind.Code, 'test 2', 'javascript')]);
		logger.debug(`skip(resource=${resource}): notebookEdit → ${notebookEdit}`);
		const edit = new vscode.WorkspaceEdit();
		logger.debug(`skip(resource=${resource}): edit → ${edit}`);
		edit.set(notebook.uri, [notebookEdit]);
		await vscode.workspace.applyEdit(edit);
		assert.strictEqual(notebook.isDirty, true);

		const saveEvent = asPromise(vscode.workspace.onDidSaveNotebookDocument);
		logger.debug(`skip(resource=${resource}): saveEvent → ${saveEvent}`);
		await notebook.save();
		await saveEvent;

		assert.strictEqual(notebook.isDirty, false);
	});
});

suite('Notebook & LiveShare', function () {
logger.debug('>>> Entering suite()');

	const suiteDisposables: vscode.Disposable[] = [];
	const notebookType = 'vsls-testing';
	logger.debug(`suite(): notebookType → ${notebookType}`);

	suiteTeardown(() => {
		vscode.Disposable.from(...suiteDisposables).dispose();
	});

	suiteSetup(function () {

		suiteDisposables.push(vscode.workspace.registerNotebookSerializer(notebookType, new class implements vscode.NotebookSerializer {
			deserializeNotebook(content: Uint8Array, _token: vscode.CancellationToken): vscode.NotebookData | Thenable<vscode.NotebookData> {
				const value = new TextDecoder().decode(content);
				const cell1 = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, value, 'fooLang');
				cell1.outputs = [new vscode.NotebookCellOutput([vscode.NotebookCellOutputItem.stderr(value)])];
				return new vscode.NotebookData([cell1]);
			}
			serializeNotebook(data: vscode.NotebookData, _token: vscode.CancellationToken): Uint8Array | Thenable<Uint8Array> {
				return new TextEncoder().encode(data.cells[0].value);
			}
		}, {}, {
			displayName: 'LS',
			filenamePattern: ['*'],
		}));
	});

	test('command: vscode.resolveNotebookContentProviders', async function () {
	logger.debug(`>>> Entering test(Info=${Info})`);

		type Info = { viewType: string; displayName: string; filenamePattern: string[] };

		const info = await vscode.commands.executeCommand<Info[]>('vscode.resolveNotebookContentProviders');
		logger.debug(`test(Info=${Info}): info → ${info}`);
		assert.strictEqual(Array.isArray(info), true);

		const item = info.find(item => item.viewType === notebookType);
		logger.debug(`test(Info=${Info}): item → ${item}`);
		assert.ok(item);
		assert.strictEqual(item?.viewType, notebookType);
	});

	test('command: vscode.executeDataToNotebook', async function () {
		const value = 'dataToNotebook';
		const data = await vscode.commands.executeCommand<vscode.NotebookData>('vscode.executeDataToNotebook', notebookType, new TextEncoder().encode(value));
		assert.ok(data instanceof vscode.NotebookData);
		assert.strictEqual(data.cells.length, 1);
		assert.strictEqual(data.cells[0].value, value);
		assert.strictEqual(new TextDecoder().decode(data.cells[0].outputs![0].items[0].data), value);
		logger.debug(`test(value=${value}): value → ${value}`);
		logger.debug(`test(notebook=${notebook}): notebook → ${notebook}`);
		logger.debug(`test(value=${value}): data → ${data}`);
	});

	test('command: vscode.executeNotebookToData', async function () {
		const value = 'notebookToData';
		const notebook = new vscode.NotebookData([new vscode.NotebookCellData(vscode.NotebookCellKind.Code, value, 'fooLang')]);
		const data = await vscode.commands.executeCommand<Uint8Array>('vscode.executeNotebookToData', notebookType, notebook);
		assert.ok(data instanceof Uint8Array);
		assert.deepStrictEqual(new TextDecoder().decode(data), value);
	});
});
