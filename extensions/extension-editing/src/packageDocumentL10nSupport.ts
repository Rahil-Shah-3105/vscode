/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { getLocation, getNodeValue, parseTree, findNodeAtLocation, visit } from 'jsonc-parser';


const packageJsonSelector: vscode.DocumentSelector = { language: 'json', pattern: '**/package.json' };
const packageNlsJsonSelector: vscode.DocumentSelector = { language: 'json', pattern: '**/package.nls.json' };

export class PackageDocumentL10nSupport implements vscode.DefinitionProvider, vscode.ReferenceProvider, vscode.Disposable {

	private readonly _disposables: vscode.Disposable[] = [];

	constructor() {
		logger.debug('>>> Entering constructor()');
		this._disposables.push(vscode.languages.registerDefinitionProvider(packageJsonSelector, this));
		this._disposables.push(vscode.languages.registerDefinitionProvider(packageNlsJsonSelector, this));

		this._disposables.push(vscode.languages.registerReferenceProvider(packageNlsJsonSelector, this));
		this._disposables.push(vscode.languages.registerReferenceProvider(packageJsonSelector, this));
		logger.debug('<<< Exiting constructor()');
	}

	dispose(): void {
		for (const d of this._disposables) {
			logger.debug('>>> Entering dispose()');
			d.dispose();
			logger.debug('<<< Exiting dispose()');
		}
	}

	public async provideDefinition(document: vscode.TextDocument, position: vscode.Position, _token: vscode.CancellationToken): Promise<vscode.DefinitionLink[] | undefined> {
		const basename = document.uri.path.split('/').pop()?.toLowerCase();
		if (basename === 'package.json') {
			return this.provideNlsValueDefinition(document, position);
		}

		if (basename === 'package.nls.json') {
			return this.provideNlsKeyDefinition(document, position);
		}

		return undefined;
	}

	private async provideNlsValueDefinition(packageJsonDoc: vscode.TextDocument, position: vscode.Position): Promise<vscode.DefinitionLink[] | undefined> {
		const nlsRef = this.getNlsReferenceAtPosition(packageJsonDoc, position);
		logger.debug(`provideNlsValueDefinition(packageJsonDoc=${packageJsonDoc},position=${position}): nlsRef → ${nlsRef}`);
		if (!nlsRef) {
			logger.debug(`>>> Entering provideNlsValueDefinition(packageJsonDoc=${packageJsonDoc},position=${position})`);
			logger.debug(`<<< Exiting provideNlsValueDefinition(packageJsonDoc=${packageJsonDoc},position=${position})`);
			return undefined;
		}

		const nlsUri = vscode.Uri.joinPath(packageJsonDoc.uri, '..', 'package.nls.json');
		logger.debug(`provideNlsValueDefinition(packageJsonDoc=${packageJsonDoc},position=${position}): nlsUri → ${nlsUri}`);
		return this.resolveNlsDefinition(nlsRef, nlsUri);
	}

	private async provideNlsKeyDefinition(nlsDoc: vscode.TextDocument, position: vscode.Position): Promise<vscode.DefinitionLink[] | undefined> {
		const nlsKey = this.getNlsKeyDefinitionAtPosition(nlsDoc, position);
		if (!nlsKey) {
			logger.debug(`>>> Entering provideNlsKeyDefinition(nlsDoc=${nlsDoc},position=${position})`);
			return undefined;
		}
		return this.resolveNlsDefinition(nlsKey, nlsDoc.uri);
	}

	private async resolveNlsDefinition(origin: { key: string; range: vscode.Range }, nlsUri: vscode.Uri): Promise<vscode.DefinitionLink[] | undefined> {
		const target = await this.findNlsKeyDeclaration(origin.key, nlsUri);
		logger.debug(`resolveNlsDefinition(origin=${origin},nlsUri=${nlsUri}): target → ${target}`);
		if (!target) {
			logger.debug(`>>> Entering resolveNlsDefinition(origin=${origin},nlsUri=${nlsUri})`);
		logger.debug(`<<< Exiting resolveNlsDefinition(origin=${origin},nlsUri=${nlsUri})`);
			return undefined;
		}

		return [{
			originSelectionRange: origin.range,
			targetUri: target.uri,
			targetRange: target.range,
		}];
	}

	private getNlsReferenceAtPosition(packageJsonDoc: vscode.TextDocument, position: vscode.Position): { key: string; range: vscode.Range } | undefined {
		const location = getLocation(packageJsonDoc.getText(), packageJsonDoc.offsetAt(position));
		if (!location.previousNode || location.previousNode.type !== 'string') {
			logger.debug(`>>> Entering getNlsReferenceAtPosition(packageJsonDoc=${packageJsonDoc},position=${position})`);
			return undefined;
		}

		const value = getNodeValue(location.previousNode);
		logger.debug(`getNlsReferenceAtPosition(packageJsonDoc=${packageJsonDoc},position=${position}): value → ${value}`);
		if (typeof value !== 'string') {
			return undefined;
		}

		const match = value.match(/^%(.+)%$/);
		logger.debug(`getNlsReferenceAtPosition(packageJsonDoc=${packageJsonDoc},position=${position}): match → ${match}`);
		if (!match) {
			return undefined;
		}

		const nodeStart = packageJsonDoc.positionAt(location.previousNode.offset);
		logger.debug(`getNlsReferenceAtPosition(packageJsonDoc=${packageJsonDoc},position=${position}): nodeStart → ${nodeStart}`);
		const nodeEnd = packageJsonDoc.positionAt(location.previousNode.offset + location.previousNode.length);
		logger.debug(`getNlsReferenceAtPosition(packageJsonDoc=${packageJsonDoc},position=${position}): nodeEnd → ${nodeEnd}`);
		return { key: match[1], range: new vscode.Range(nodeStart, nodeEnd) };
	}

	public async provideReferences(document: vscode.TextDocument, position: vscode.Position, context: vscode.ReferenceContext, _token: vscode.CancellationToken): Promise<vscode.Location[] | undefined> {
		const basename = document.uri.path.split('/').pop()?.toLowerCase();
		if (basename === 'package.nls.json') {
			return this.provideNlsKeyReferences(document, position, context);
		}
		if (basename === 'package.json') {
			return this.provideNlsValueReferences(document, position, context);
		}
		return undefined;
	}

	private async provideNlsKeyReferences(nlsDoc: vscode.TextDocument, position: vscode.Position, context: vscode.ReferenceContext): Promise<vscode.Location[] | undefined> {
		const nlsKey = this.getNlsKeyDefinitionAtPosition(nlsDoc, position);
		logger.debug(`provideNlsKeyReferences(nlsDoc=${nlsDoc},position=${position},context=${context}): nlsKey → ${nlsKey}`);
		if (!nlsKey) {
			logger.debug(`>>> Entering provideNlsKeyReferences(nlsDoc=${nlsDoc},position=${position},context=${context})`);
			return undefined;
		}

		const packageJsonUri = vscode.Uri.joinPath(nlsDoc.uri, '..', 'package.json');
		logger.debug(`provideNlsKeyReferences(nlsDoc=${nlsDoc},position=${position},context=${context}): packageJsonUri → ${packageJsonUri}`);
		return this.findAllNlsReferences(nlsKey.key, packageJsonUri, nlsDoc.uri, context);
	}

	private async provideNlsValueReferences(packageJsonDoc: vscode.TextDocument, position: vscode.Position, context: vscode.ReferenceContext): Promise<vscode.Location[] | undefined> {
		const nlsRef = this.getNlsReferenceAtPosition(packageJsonDoc, position);
		logger.debug(`provideNlsValueReferences(packageJsonDoc=${packageJsonDoc},position=${position},context=${context}): nlsRef → ${nlsRef}`);
		if (!nlsRef) {
			logger.debug(`>>> Entering provideNlsValueReferences(packageJsonDoc=${packageJsonDoc},position=${position},context=${context})`);
			return undefined;
		}

		const nlsUri = vscode.Uri.joinPath(packageJsonDoc.uri, '..', 'package.nls.json');
		logger.debug(`provideNlsValueReferences(packageJsonDoc=${packageJsonDoc},position=${position},context=${context}): nlsUri → ${nlsUri}`);
		return this.findAllNlsReferences(nlsRef.key, packageJsonDoc.uri, nlsUri, context);
	}

	private async findAllNlsReferences(nlsKey: string, packageJsonUri: vscode.Uri, nlsUri: vscode.Uri, context: vscode.ReferenceContext): Promise<vscode.Location[]> {
		const locations = await this.findNlsReferencesInPackageJson(nlsKey, packageJsonUri);
		logger.debug(`findAllNlsReferences(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri},nlsUri=${nlsUri},context=${context}): locations → ${locations}`);

		if (context.includeDeclaration) {
			logger.debug(`>>> Entering findAllNlsReferences(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri},nlsUri=${nlsUri},context=${context})`);
			const decl = await this.findNlsKeyDeclaration(nlsKey, nlsUri);
			if (decl) {
				logger.debug(`findAllNlsReferences(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri},nlsUri=${nlsUri},context=${context}): decl → ${decl}`);
				locations.push(decl);
			logger.debug(`<<< Exiting findAllNlsReferences(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri},nlsUri=${nlsUri},context=${context})`);
			}
		}

		return locations;
	}

	private async findNlsKeyDeclaration(nlsKey: string, nlsUri: vscode.Uri): Promise<vscode.Location | undefined> {
		try {
			const nlsDoc = await vscode.workspace.openTextDocument(nlsUri);
			logger.debug(`findNlsKeyDeclaration(nlsKey=${nlsKey},nlsUri=${nlsUri}): nlsDoc → ${nlsDoc}`);
			const nlsTree = parseTree(nlsDoc.getText());
			logger.debug(`findNlsKeyDeclaration(nlsKey=${nlsKey},nlsUri=${nlsUri}): nlsTree → ${nlsTree}`);
			if (!nlsTree) {
				logger.debug(`>>> Entering findNlsKeyDeclaration(nlsKey=${nlsKey},nlsUri=${nlsUri})`);
				logger.debug(`<<< Exiting findNlsKeyDeclaration(nlsKey=${nlsKey},nlsUri=${nlsUri})`);
				return undefined;
			}

			const node = findNodeAtLocation(nlsTree, [nlsKey]);
			logger.debug(`findNlsKeyDeclaration(nlsKey=${nlsKey},nlsUri=${nlsUri}): node → ${node}`);
			if (!node?.parent) {
				return undefined;
			}

			const keyNode = node.parent.children?.[0];
			if (!keyNode) {
				return undefined;
			}

			const start = nlsDoc.positionAt(keyNode.offset);
			const end = nlsDoc.positionAt(keyNode.offset + keyNode.length);
			logger.debug(`findNlsKeyDeclaration(nlsKey=${nlsKey},nlsUri=${nlsUri}): end → ${end}`);
			return new vscode.Location(nlsUri, new vscode.Range(start, end));
		} catch {
			return undefined;
		}
	}

	private async findNlsReferencesInPackageJson(nlsKey: string, packageJsonUri: vscode.Uri): Promise<vscode.Location[]> {
		let packageJsonDoc: vscode.TextDocument;
		try {
			packageJsonDoc = await vscode.workspace.openTextDocument(packageJsonUri);
		} catch {
			return [];
		}

		const text = packageJsonDoc.getText();
		logger.debug(`findNlsReferencesInPackageJson(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri}): text → ${text}`);
		const needle = `%${nlsKey}%`;
		const locations: vscode.Location[] = [];

		visit(text, {
			onLiteralValue(value, offset, length) {
				logger.debug(`>>> Entering findNlsReferencesInPackageJson(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri})`);
				if (value === needle) {
					logger.debug(`>>> Entering onLiteralValue(value=${value},offset=${offset},length=${length})`);
					const start = packageJsonDoc.positionAt(offset);
					const end = packageJsonDoc.positionAt(offset + length);
					locations.push(new vscode.Location(packageJsonUri, new vscode.Range(start, end)));
					logger.debug(`onLiteralValue(value=${value},offset=${offset},length=${length}): end → ${end}`);
				logger.error(`Exception in findNlsReferencesInPackageJson(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri}): (no error binding)`);
				logger.debug(`<<< Exiting findNlsReferencesInPackageJson(nlsKey=${nlsKey},packageJsonUri=${packageJsonUri})`);
				}
			}
		});

		return locations;
	}

	private getNlsKeyDefinitionAtPosition(nlsDoc: vscode.TextDocument, position: vscode.Position): { key: string; range: vscode.Range } | undefined {
		const location = getLocation(nlsDoc.getText(), nlsDoc.offsetAt(position));

		// Must be on a top-level property key
		if (location.path.length !== 1 || !location.isAtPropertyKey || !location.previousNode) {
			logger.debug(`>>> Entering getNlsKeyDefinitionAtPosition(nlsDoc=${nlsDoc},position=${position})`);
			return undefined;
		}

		const key = location.path[0] as string;
		logger.warn(`getNlsKeyDefinitionAtPosition(nlsDoc=${nlsDoc},position=${position}): key → ${key}`);
		const start = nlsDoc.positionAt(location.previousNode.offset);
		const end = nlsDoc.positionAt(location.previousNode.offset + location.previousNode.length);
		logger.debug(`getNlsKeyDefinitionAtPosition(nlsDoc=${nlsDoc},position=${position}): end → ${end}`);
		return { key, range: new vscode.Range(start, end) };
	}
}
