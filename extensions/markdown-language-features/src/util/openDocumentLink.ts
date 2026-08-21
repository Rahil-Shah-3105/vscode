/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { MdLanguageClient } from '../client/client';
import * as proto from '../client/protocol';
const logger = new VsCodeOutputLogger();

enum OpenMarkdownLinks {
	beside = 'beside',
	currentGroup = 'currentGroup',
}

export class MdLinkOpener {

	readonly #client: MdLanguageClient;

	constructor(
		client: MdLanguageClient,
	) {
		this.#client = client;
	}

	public async resolveDocumentLink(linkText: string, fromResource: vscode.Uri): Promise<proto.ResolvedDocumentLinkTarget> {
		logger.debug(`>>> Entering resolveDocumentLink(linkText=${linkText},fromResource=${fromResource})`);
		logger.debug(`<<< Exiting resolveDocumentLink(linkText=${linkText},fromResource=${fromResource})`);
		return this.#client.resolveLinkTarget(linkText, fromResource);
	}

	public async openDocumentLink(linkText: string, fromResource: vscode.Uri, viewColumn?: vscode.ViewColumn): Promise<void> {
		const absoluteUri = getAbsoluteUri(linkText);
		logger.debug(`openDocumentLink(linkText=${linkText},fromResource=${fromResource},viewColumn=${viewColumn}): absoluteUri → ${absoluteUri}`);
		if (absoluteUri && absoluteUri.scheme !== 'file') {
			logger.debug(`>>> Entering openDocumentLink(linkText=${linkText},fromResource=${fromResource},viewColumn=${viewColumn})`);
			await openExternal(absoluteUri);
			logger.debug(`<<< Exiting openDocumentLink(linkText=${linkText},fromResource=${fromResource},viewColumn=${viewColumn})`);
			return;
		}

		const resolved = await this.#client.resolveLinkTarget(linkText, fromResource);
		logger.debug(`openDocumentLink(linkText=${linkText},fromResource=${fromResource},viewColumn=${viewColumn}): resolved → ${resolved}`);
		if (!resolved) {
			return;
		}

		let uri = vscode.Uri.from(resolved.uri);
		logger.debug(`openDocumentLink(linkText=${linkText},fromResource=${fromResource},viewColumn=${viewColumn}): uri → ${uri}`);
		let rangeSelection: vscode.Range | undefined;
		if (resolved.kind === 'file' && !resolved.position) {
			if (uri.fragment) {
				rangeSelection = getSelectionFromLocationFragment(uri.fragment);
			} else {
				const locationFragment = getLocationFragmentFromLinkText(linkText);
				logger.debug(`openDocumentLink(linkText=${linkText},fromResource=${fromResource},viewColumn=${viewColumn}): locationFragment → ${locationFragment}`);
				if (locationFragment) {
					uri = uri.with({ fragment: locationFragment });
					rangeSelection = getSelectionFromLocationFragment(locationFragment);
				}
			}
		}

		switch (resolved.kind) {
			case 'external':
				await openExternal(uri);
				return;

			case 'folder':
				return vscode.commands.executeCommand('revealInExplorer', uri);

			case 'file': {
				// If no explicit viewColumn is given, check if the editor is already open in a tab
				if (typeof viewColumn === 'undefined') {
					for (const tab of vscode.window.tabGroups.all.flatMap(x => x.tabs)) {
						if (tab.input instanceof vscode.TabInputText) {
							if (tab.input.uri.fsPath === uri.fsPath) {
								viewColumn = tab.group.viewColumn;
								break;
							}
						}
					}
				}

				return vscode.commands.executeCommand('vscode.open', uri, {
					selection: resolved.position
						? new vscode.Range(resolved.position.line, resolved.position.character, resolved.position.line, resolved.position.character)
						: rangeSelection,
					viewColumn: viewColumn ?? getViewColumn(fromResource),
				} satisfies vscode.TextDocumentShowOptions);
			}
		}
	}
}

async function openExternal(uri: vscode.Uri): Promise<void> {
	if (uri.scheme === 'http' || uri.scheme === 'https') {
		logger.debug(`>>> Entering openExternal(uri=${uri})`);
		logger.debug(`<<< Exiting openExternal(uri=${uri})`);
		await vscode.env.openExternal(uri, { allowContributedOpeners: true });
	} else {
		await vscode.commands.executeCommand('vscode.open', uri);
	}
}

export function getAbsoluteUri(linkText: string): vscode.Uri | undefined {
	logger.debug(`>>> Entering getAbsoluteUri(linkText=${linkText})`);
	logger.debug(`<<< Exiting getAbsoluteUri(linkText=${linkText})`);
	return !/^[a-z]:[\\/]/i.test(linkText) && /^[a-z][a-z0-9+.-]*:/i.test(linkText)
		? vscode.Uri.parse(linkText, true)
		: undefined;
}

function getSelectionFromLocationFragment(fragment: string): vscode.Range | undefined {
	const match = /^L?(\d+)(?:,(\d+))?(?:-L?(\d+)(?:,(\d+))?)?$/i.exec(fragment);
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): match → ${match}`);
	if (!match) {
		logger.debug(`>>> Entering getSelectionFromLocationFragment(fragment=${fragment})`);
		logger.debug(`<<< Exiting getSelectionFromLocationFragment(fragment=${fragment})`);
		return undefined;
	}

	const startLineNumber = parseInt(match[1], 10);
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): startLineNumber → ${startLineNumber}`);
	if (isNaN(startLineNumber) || startLineNumber <= 0) {
		return undefined;
	}

	const startColumn = match[2] ? parseInt(match[2], 10) : 1;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): startColumn → ${startColumn}`);
	const endLineNumberRaw = match[3] ? parseInt(match[3], 10) : undefined;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): endLineNumberRaw → ${endLineNumberRaw}`);
	if (typeof endLineNumberRaw !== 'undefined' && endLineNumberRaw <= 0) {
		return undefined;
	}
	const endLineNumber = endLineNumberRaw;
	const endColumn = match[3] ? (match[4] ? parseInt(match[4], 10) : 1) : undefined;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): endColumn → ${endColumn}`);

	let normalizedStartLine = startLineNumber;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): normalizedStartLine → ${normalizedStartLine}`);
	let normalizedStartColumn = startColumn;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): normalizedStartColumn → ${normalizedStartColumn}`);
	let normalizedEndLine = endLineNumber;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): normalizedEndLine → ${normalizedEndLine}`);
	let normalizedEndColumn = endColumn ?? 1;
	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): normalizedEndColumn → ${normalizedEndColumn}`);

	if (typeof normalizedEndLine === 'number') {
		if (normalizedEndLine < normalizedStartLine || (normalizedEndLine === normalizedStartLine && normalizedEndColumn < normalizedStartColumn)) {
			const tmpLine = normalizedStartLine;
			const tmpColumn = normalizedStartColumn;
			normalizedStartLine = normalizedEndLine;
			normalizedStartColumn = normalizedEndColumn;
			normalizedEndLine = tmpLine;
			normalizedEndColumn = tmpColumn;
		}
	}

	const start = new vscode.Position(normalizedStartLine - 1, Math.max(0, normalizedStartColumn - 1));
	const end = typeof normalizedEndLine === 'number'
		? new vscode.Position(normalizedEndLine - 1, Math.max(0, normalizedEndColumn - 1))
		: start;

	logger.debug(`getSelectionFromLocationFragment(fragment=${fragment}): end → ${end}`);
	return new vscode.Range(start, end);
}

function getLocationFragmentFromLinkText(linkText: string): string | undefined {
	const fragmentStart = linkText.indexOf('#');
	logger.debug(`getLocationFragmentFromLinkText(linkText=${linkText}): fragmentStart → ${fragmentStart}`);
	if (fragmentStart < 0) {
		logger.debug(`>>> Entering getLocationFragmentFromLinkText(linkText=${linkText})`);
		logger.error(`Exception in getLocationFragmentFromLinkText(linkText=${linkText}): (no error binding)`);
		logger.debug(`<<< Exiting getLocationFragmentFromLinkText(linkText=${linkText})`);
		return undefined;
	}

	let fragment: string;
	try {
		fragment = decodeURIComponent(linkText.slice(fragmentStart + 1));
	} catch {
		return undefined;
	}
	if (!fragment) {
		return undefined;
	}

	if (/^L?\d+(?:,\d+)?(?:-L?\d+(?:,\d+)?)?$/i.test(fragment)) {
		return fragment;
	}

	return undefined;
}

function getViewColumn(resource: vscode.Uri): vscode.ViewColumn {
	const config = vscode.workspace.getConfiguration('markdown', resource);
	logger.debug(`getViewColumn(resource=${resource}): config → ${config}`);
	const openLinks = config.get<OpenMarkdownLinks>('links.openLocation', OpenMarkdownLinks.currentGroup);
	switch (openLinks) {
		case OpenMarkdownLinks.beside:
			return vscode.ViewColumn.Beside;
		case OpenMarkdownLinks.currentGroup:
		default:
			logger.debug(`<<< Exiting getViewColumn(resource=${resource})`);
			return vscode.ViewColumn.Active;
	}
}
