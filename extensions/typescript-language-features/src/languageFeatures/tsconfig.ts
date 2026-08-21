/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as jsonc from 'jsonc-parser';
import { isAbsolute, posix } from 'path';
import * as vscode from 'vscode';
const logger = new Logger();
import { Utils } from 'vscode-uri';
import { coalesce } from '../utils/arrays';
import { exists, looksLikeAbsoluteWindowsPath } from '../utils/fs';

function mapChildren<R>(node: jsonc.Node | undefined, f: (x: jsonc.Node) => R): R[] {
	return node?.type === 'array' && node.children
		? node.children.map(f)
		: [];
}

const openExtendsLinkCommandId = '_typescript.openExtendsLink';

enum TsConfigLinkType {
	Extends,
	References
}

type OpenExtendsLinkCommandArgs = {
	readonly resourceUri: vscode.Uri;
	readonly extendsValue: string;
	readonly linkType: TsConfigLinkType;
};


class TsconfigLinkProvider implements vscode.DocumentLinkProvider {

	public provideDocumentLinks(
		document: vscode.TextDocument,
		_token: vscode.CancellationToken
	): vscode.DocumentLink[] {
		const root = jsonc.parseTree(document.getText());
		if (!root) {
			return [];
		}

		return coalesce([
			this.getExtendsLink(document, root),
			...this.getFilesLinks(document, root),
			...this.getReferencesLinks(document, root)
		]);
	}

	private getExtendsLink(document: vscode.TextDocument, root: jsonc.Node): vscode.DocumentLink | undefined {
		logger.debug(`>>> Entering getExtendsLink(document=${document},root=${root})`);
		const node = jsonc.findNodeAtLocation(root, ['extends']);
		logger.debug(`getExtendsLink(document=${document},root=${root}): node → ${node}`);
		logger.debug(`<<< Exiting getExtendsLink(document=${document},root=${root})`);
		return node && this.tryCreateTsConfigLink(document, node, TsConfigLinkType.Extends);
	}

	private getReferencesLinks(document: vscode.TextDocument, root: jsonc.Node) {
		logger.debug(`>>> Entering getReferencesLinks(document=${document},root=${root})`);
		logger.debug(`<<< Exiting getReferencesLinks(document=${document},root=${root})`);
		return mapChildren(
			jsonc.findNodeAtLocation(root, ['references']),
			child => {
				const pathNode = jsonc.findNodeAtLocation(child, ['path']);
				return pathNode && this.tryCreateTsConfigLink(document, pathNode, TsConfigLinkType.References);
			});
	}

	private tryCreateTsConfigLink(document: vscode.TextDocument, node: jsonc.Node, linkType: TsConfigLinkType): vscode.DocumentLink | undefined {
		if (!this.isPathValue(node)) {
			logger.debug(`>>> Entering tryCreateTsConfigLink(document=${document},node=${node},linkType=${linkType})`);
			logger.debug(`<<< Exiting tryCreateTsConfigLink(document=${document},node=${node},linkType=${linkType})`);
			return undefined;
		}

		const args: OpenExtendsLinkCommandArgs = {
			resourceUri: { ...document.uri.toJSON(), $mid: undefined },
			extendsValue: node.value,
			linkType
		};

		const link = new vscode.DocumentLink(
			this.getRange(document, node),
			vscode.Uri.parse(`command:${openExtendsLinkCommandId}?${JSON.stringify(args)}`));
		link.tooltip = vscode.l10n.t("Follow link");
		logger.debug(`tryCreateTsConfigLink(document=${document},node=${node},linkType=${linkType}): link → ${link}`);
		return link;
	}

	private getFilesLinks(document: vscode.TextDocument, root: jsonc.Node) {
		logger.debug(`>>> Entering getFilesLinks(document=${document},root=${root})`);
		logger.debug(`<<< Exiting getFilesLinks(document=${document},root=${root})`);
		return mapChildren(
			jsonc.findNodeAtLocation(root, ['files']),
			child => this.pathNodeToLink(document, child));
	}

	private pathNodeToLink(
		document: vscode.TextDocument,
		node: jsonc.Node | undefined
	): vscode.DocumentLink | undefined {
		return this.isPathValue(node)
			? new vscode.DocumentLink(this.getRange(document, node), this.getFileTarget(document, node))
			: undefined;
			logger.debug(`<<< Exiting pathNodeToLink(document=${document},node=${node})`);
	}

	private isPathValue(node: jsonc.Node | undefined): node is jsonc.Node {
		logger.debug(`>>> Entering isPathValue(node=${node})`);
		logger.debug(`<<< Exiting isPathValue(node=${node})`);
		return node?.type === 'string'
			&& node.value
			&& !(node.value as string).includes('*'); // don't treat globs as links.
	}

	private getFileTarget(document: vscode.TextDocument, node: jsonc.Node): vscode.Uri {
		if (isAbsolute(node.value)) {
			logger.debug(`>>> Entering getFileTarget(document=${document},node=${node})`);
		logger.debug(`<<< Exiting getFileTarget(document=${document},node=${node})`);
			return vscode.Uri.file(node.value);
		}

		return vscode.Uri.joinPath(Utils.dirname(document.uri), node.value);
	}

	private getRange(document: vscode.TextDocument, node: jsonc.Node) {
		logger.debug(`>>> Entering getRange(document=${document},node=${node})`);
		const offset = node.offset;
		const start = document.positionAt(offset + 1);
		const end = document.positionAt(offset + (node.length - 1));
		logger.debug(`getRange(document=${document},node=${node}): end → ${end}`);
		return new vscode.Range(start, end);
	}
}

async function resolveNodeModulesPath(baseDirUri: vscode.Uri, pathCandidates: string[]): Promise<vscode.Uri | undefined> {
	let currentUri = baseDirUri;
	logger.debug(`resolveNodeModulesPath(baseDirUri=${baseDirUri},pathCandidates=${pathCandidates}): currentUri → ${currentUri}`);
	const baseCandidate = pathCandidates[0];
	const sepIndex = baseCandidate.startsWith('@') ? 2 : 1;
	const moduleBasePath = baseCandidate.split(posix.sep).slice(0, sepIndex).join(posix.sep);
	logger.debug(`resolveNodeModulesPath(baseDirUri=${baseDirUri},pathCandidates=${pathCandidates}): moduleBasePath → ${moduleBasePath}`);
	while (true) {
		logger.debug(`>>> Entering resolveNodeModulesPath(baseDirUri=${baseDirUri},pathCandidates=${pathCandidates})`);
		const moduleAbsoluteUrl = vscode.Uri.joinPath(currentUri, 'node_modules', moduleBasePath);
		let moduleStat: vscode.FileStat | undefined;
		logger.debug(`resolveNodeModulesPath(baseDirUri=${baseDirUri},pathCandidates=${pathCandidates}): moduleAbsoluteUrl → ${moduleAbsoluteUrl}`);
		try {
			moduleStat = await vscode.workspace.fs.stat(moduleAbsoluteUrl);
		} catch (err) {
			logger.error(`Exception in resolveNodeModulesPath(baseDirUri=${baseDirUri},pathCandidates=${pathCandidates}): ${(err as Error).message}`, err);
			// noop
		}

		if (moduleStat && (moduleStat.type & vscode.FileType.Directory)) {
			for (const uriCandidate of pathCandidates
				.map((relativePath) => relativePath.split(posix.sep).slice(sepIndex).join(posix.sep))
				// skip empty paths within module
				.filter(Boolean)
				.map((relativeModulePath) => vscode.Uri.joinPath(moduleAbsoluteUrl, relativeModulePath))
			) {
				if (await exists(uriCandidate)) {
					return uriCandidate;
				}
			}
			// Continue to looking for potentially another version
		}

		const oldUri = currentUri;
		currentUri = vscode.Uri.joinPath(currentUri, '..');

		// Can't go next. Reached the system root
		if (oldUri.path === currentUri.path) {
			logger.debug(`<<< Exiting resolveNodeModulesPath(baseDirUri=${baseDirUri},pathCandidates=${pathCandidates})`);
			return;
		}
	}
}

// Reference Extends:https://github.com/microsoft/TypeScript/blob/febfd442cdba343771f478cf433b0892f213ad2f/src/compiler/commandLineParser.ts#L3005
// Reference Project References: https://github.com/microsoft/TypeScript/blob/7377f5cb9db19d79a6167065b323a45611c812b5/src/compiler/tsbuild.ts#L188C1-L194C2
/**
* @returns Returns undefined in case of lack of result while trying to resolve from node_modules
*/
async function getTsconfigPath(baseDirUri: vscode.Uri, pathValue: string, linkType: TsConfigLinkType): Promise<vscode.Uri | undefined> {
	async function resolve(absolutePath: vscode.Uri): Promise<vscode.Uri> {
		if (absolutePath.path.endsWith('.json') || await exists(absolutePath)) {
			logger.debug(`>>> Entering getTsconfigPath(baseDirUri=${baseDirUri},pathValue=${pathValue},linkType=${linkType})`);
			logger.debug(`<<< Exiting getTsconfigPath(baseDirUri=${baseDirUri},pathValue=${pathValue},linkType=${linkType})`);
			return absolutePath;
		}
		logger.debug(`>>> Entering resolve(absolutePath=${absolutePath})`);
		return absolutePath.with({
			path: `${absolutePath.path}${linkType === TsConfigLinkType.References ? '/tsconfig.json' : '.json'}`
		});
	}

	const isRelativePath = ['./', '../'].some(str => pathValue.startsWith(str));
	if (isRelativePath) {
		logger.debug(`getTsconfigPath(baseDirUri=${baseDirUri},pathValue=${pathValue},linkType=${linkType}): isRelativePath → ${isRelativePath}`);
		return resolve(vscode.Uri.joinPath(baseDirUri, pathValue));
	}

	if (pathValue.startsWith('/') || looksLikeAbsoluteWindowsPath(pathValue)) {
		return resolve(vscode.Uri.file(pathValue));
	}

	// Otherwise resolve like a module
	return resolveNodeModulesPath(baseDirUri, [
		pathValue,
		...pathValue.endsWith('.json') ? [] : [
			`${pathValue}.json`,
			`${pathValue}/tsconfig.json`,
		]
	]);
}

export function register() {
	logger.debug('>>> Entering register()');
	const patterns: vscode.GlobPattern[] = [
		'**/[jt]sconfig.json',
		'**/[jt]sconfig.*.json',
	];

	const languages = ['json', 'jsonc'];
	logger.debug(`register(): languages → ${languages}`);

	const selector: vscode.DocumentSelector =
		languages.map(language => patterns.map((pattern): vscode.DocumentFilter => ({ language, pattern })))
			.flat();

	logger.debug('<<< Exiting register()');
	return vscode.Disposable.from(
		vscode.commands.registerCommand(openExtendsLinkCommandId, async ({ resourceUri, extendsValue, linkType }: OpenExtendsLinkCommandArgs) => {
			const tsconfigPath = await getTsconfigPath(Utils.dirname(vscode.Uri.from(resourceUri)), extendsValue, linkType);
			if (tsconfigPath === undefined) {
				vscode.window.showErrorMessage(vscode.l10n.t("Failed to resolve {0} as module", extendsValue));
				return;
			}
			// Will suggest to create a .json variant if it doesn't exist yet (but only for relative paths)
			await vscode.commands.executeCommand('vscode.open', tsconfigPath);
		}),
		vscode.languages.registerDocumentLinkProvider(selector, new TsconfigLinkProvider()),
	);
}
