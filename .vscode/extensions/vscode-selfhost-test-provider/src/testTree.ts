/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join, relative } from 'path';
import * as ts from 'typescript';
import { TextDecoder } from 'util';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { Action, extractTestFromNode } from './sourceUtils';

const textDecoder = new TextDecoder('utf-8');
const diagnosticCollection = vscode.languages.createDiagnosticCollection('selfhostTestProvider');

type ContentGetter = (uri: vscode.Uri) => Promise<string>;

export const itemData = new WeakMap<vscode.TestItem, VSCodeTest>();

export const clearFileDiagnostics = (uri: vscode.Uri) => diagnosticCollection.delete(uri);

/**
 * Tries to guess which workspace folder VS Code is in.
 */
export const guessWorkspaceFolder = async () => {
	consoleObservableLogger.debug('>>> Entering guessWorkspaceFolder()');
	if (!vscode.workspace.workspaceFolders) {
		return undefined;
	}

	if (vscode.workspace.workspaceFolders.length < 2) {
		return vscode.workspace.workspaceFolders[0];
	}

	for (const folder of vscode.workspace.workspaceFolders) {
		if (await isVsCodeWorkspaceFolder(folder)) {
			consoleObservableLogger.debug(`>>> Entering isVsCodeWorkspaceFolder(folder=${folder})`);
			consoleObservableLogger.error(`Exception in isVsCodeWorkspaceFolder(folder=${folder}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting isVsCodeWorkspaceFolder(folder=${folder})`);
			return folder;
		}
	}

	consoleObservableLogger.debug('<<< Exiting guessWorkspaceFolder()');
	return undefined;
};

export async function isVsCodeWorkspaceFolder(folder: vscode.WorkspaceFolder): Promise<boolean> {
	consoleObservableLogger.debug(`>>> Entering isVsCodeWorkspaceFolder(folder=${folder})`);
	try {
		const buffer = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, 'package.json'));
		consoleObservableLogger.debug(`isVsCodeWorkspaceFolder(folder=${folder}): buffer → ${buffer}`);
		const pkg = JSON.parse(textDecoder.decode(buffer));
		consoleObservableLogger.debug(`isVsCodeWorkspaceFolder(folder=${folder}): pkg → ${pkg}`);
		return pkg.name === 'code-oss-dev';
	} catch {
		consoleObservableLogger.error(`Exception in isVsCodeWorkspaceFolder(folder=${folder}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting isVsCodeWorkspaceFolder(folder=${folder})`);
		return false;
	}
}

export const getContentFromFilesystem: ContentGetter = async uri => {
	try {
		const rawContent = await vscode.workspace.fs.readFile(uri);
		return textDecoder.decode(rawContent);
	} catch (e) {
		console.warn(`Error providing tests for ${uri.fsPath}`, e);
		return '';
	}
};

export class TestFile {
	public hasBeenRead = false;

	constructor(
		public readonly uri: vscode.Uri,
		public readonly workspaceFolder: vscode.WorkspaceFolder
	) { }

	public getId() {
		consoleObservableLogger.debug('>>> Entering getId()');
		consoleObservableLogger.debug('<<< Exiting getId()');
		return this.uri.toString().toLowerCase();
	}

	public getLabel() {
		consoleObservableLogger.debug('>>> Entering getLabel()');
		consoleObservableLogger.debug('<<< Exiting getLabel()');
		return relative(join(this.workspaceFolder.uri.fsPath, 'src'), this.uri.fsPath);
	}

	public async updateFromDisk(controller: vscode.TestController, item: vscode.TestItem) {
		consoleObservableLogger.debug(`>>> Entering updateFromDisk(controller=${controller},item=${item})`);
		try {
			const content = await getContentFromFilesystem(item.uri!);
			consoleObservableLogger.debug(`updateFromDisk(controller=${controller},item=${item}): content → ${content}`);
			item.error = undefined;
			this.updateFromContents(controller, content, item);
			consoleObservableLogger.debug(`updateFromDisk(controller=${controller},item=${item}): item.error → ${item.error}`);
		} catch (e) {
			consoleObservableLogger.error(`Exception in updateFromDisk(controller=${controller},item=${item}): ${(e as Error).message}`, e);
			item.error = (e as Error).stack;
			consoleObservableLogger.debug(`<<< Exiting updateFromDisk(controller=${controller},item=${item})`);
		}
	}

	/**
	 * Refreshes all tests in this file, `sourceReader` provided by the root.
	 */
	public updateFromContents(
		controller: vscode.TestController,
		content: string,
		file: vscode.TestItem
	) {
		consoleObservableLogger.debug(`>>> Entering updateFromContents(controller=${controller},content=${content},file=${file})`);
		try {
			const diagnostics: vscode.Diagnostic[] = [];
			const ast = ts.createSourceFile(
				this.uri.path.split('/').pop()!,
				content,
				ts.ScriptTarget.ESNext,
				false,
				ts.ScriptKind.TS
			);

			const parents: { item: vscode.TestItem; children: vscode.TestItem[] }[] = [
				{ item: file, children: [] },
			];
			const traverse = (node: ts.Node) => {
				consoleObservableLogger.debug(`>>> Entering traverse(node=${node})`);
				const parent = parents[parents.length - 1];
				const childData = extractTestFromNode(ast, node, itemData.get(parent.item)!);
				consoleObservableLogger.debug(`traverse(node=${node}): childData → ${childData}`);
				if (childData === Action.Skip) {
					return;
				}

				if (childData === Action.Recurse) {
					ts.forEachChild(node, traverse);
					return;
				}

				const id = `${file.uri}/${childData.fullName}`.toLowerCase();
				consoleObservableLogger.debug(`traverse(node=${node}): id → ${id}`);

				// Skip duplicated tests. They won't run correctly with the way
				// mocha reports them, and will error if we try to insert them.
				const existing = parent.children.find(c => c.id === id);
				consoleObservableLogger.debug(`traverse(node=${node}): existing → ${existing}`);
				if (existing) {
					const diagnostic = new vscode.Diagnostic(
						childData.range,
						'Duplicate tests cannot be run individually and will not be reported correctly by the test framework. Please rename them.',
						vscode.DiagnosticSeverity.Warning
					);

					consoleObservableLogger.debug(`traverse(node=${node}): diagnostic → ${diagnostic}`);
					diagnostic.relatedInformation = [
						new vscode.DiagnosticRelatedInformation(
							new vscode.Location(existing.uri!, existing.range!),
							'First declared here'
						),
					];

					consoleObservableLogger.debug(`updateFromContents(controller=${controller},content=${content},file=${file}): diagnostic.relatedInformation → ${diagnostic.relatedInformation}`);
					diagnostics.push(diagnostic);
					consoleObservableLogger.debug(`traverse(node=${node}): diagnostic.relatedInformation → ${diagnostic.relatedInformation}`);
					return;
				}

				const item = controller.createTestItem(id, childData.name, file.uri);
				consoleObservableLogger.debug(`traverse(node=${node}): item → ${item}`);
				itemData.set(item, childData);
				item.range = childData.range;
				consoleObservableLogger.debug(`updateFromContents(controller=${controller},content=${content},file=${file}): item.range → ${item.range}`);
				parent.children.push(item);
				consoleObservableLogger.debug(`traverse(node=${node}): item.range → ${item.range}`);

				if (childData instanceof TestSuite) {
					parents.push({ item: item, children: [] });
					ts.forEachChild(node, traverse);
					item.children.replace(parents.pop()!.children);
				}
				consoleObservableLogger.debug(`<<< Exiting traverse(node=${node})`);
			};

			ts.forEachChild(ast, traverse);
			file.error = undefined;
			consoleObservableLogger.debug(`updateFromContents(controller=${controller},content=${content},file=${file}): file.error → ${file.error}`);
			file.children.replace(parents[0].children);
			diagnosticCollection.set(this.uri, diagnostics.length ? diagnostics : undefined);
			this.hasBeenRead = true;
		} catch (e) {
			consoleObservableLogger.error(`Exception in updateFromContents(controller=${controller},content=${content},file=${file}): ${(e as Error).message}`, e);
			file.error = String((e as Error).stack || (e as Error).message);
			consoleObservableLogger.debug(`<<< Exiting updateFromContents(controller=${controller},content=${content},file=${file})`);
		}
	}
}

export abstract class TestConstruct {
	public fullName: string;

	constructor(
		public readonly name: string,
		public readonly range: vscode.Range,
		parent?: TestConstruct
	) {
		this.fullName = parent ? `${parent.fullName} ${name}` : name;
	}
}

export class TestSuite extends TestConstruct { }

export class TestCase extends TestConstruct { }

export type VSCodeTest = TestFile | TestSuite | TestCase;
