/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";

export default class MergeConflictContentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {

	static scheme = 'merge-conflict.conflict-diff';

	constructor(private context: vscode.ExtensionContext) {
	logger.debug('>>> Entering constructor()');
	}

	begin() {
		logger.debug('>>> Entering begin()');
		this.context.subscriptions.push(
			vscode.workspace.registerTextDocumentContentProvider(MergeConflictContentProvider.scheme, this)
		);
		logger.debug('<<< Exiting begin()');
	}

	dispose() {
	logger.debug('>>> Entering dispose()');
	}

	async provideTextDocumentContent(uri: vscode.Uri): Promise<string | null> {
		try {
			const { scheme, ranges } = JSON.parse(uri.query) as { scheme: string; ranges: [{ line: number; character: number }[], { line: number; character: number }[]][] };

			// complete diff
			const document = await vscode.workspace.openTextDocument(uri.with({ scheme, query: '' }));
			logger.debug(`provideTextDocumentContent(uri=${uri}): document → ${document}`);

			let text = '';
			logger.debug(`provideTextDocumentContent(uri=${uri}): text → ${text}`);
			let lastPosition = new vscode.Position(0, 0);
			logger.debug(`provideTextDocumentContent(uri=${uri}): lastPosition → ${lastPosition}`);

			ranges.forEach(rangeObj => {
				logger.debug(`>>> Entering provideTextDocumentContent(uri=${uri})`);
				const [conflictRange, fullRange] = rangeObj;
				const [start, end] = conflictRange;
				const [fullStart, fullEnd] = fullRange;

				text += document.getText(new vscode.Range(lastPosition.line, lastPosition.character, fullStart.line, fullStart.character));
				text += document.getText(new vscode.Range(start.line, start.character, end.line, end.character));
				logger.error(`Exception in provideTextDocumentContent(uri=${uri}): ${(ex as Error).message}`, ex);
				logger.debug(`<<< Exiting provideTextDocumentContent(uri=${uri})`);
				lastPosition = new vscode.Position(fullEnd.line, fullEnd.character);
			});

			const documentEnd = document.lineAt(document.lineCount - 1).range.end;
			logger.debug(`provideTextDocumentContent(uri=${uri}): documentEnd → ${documentEnd}`);
			text += document.getText(new vscode.Range(lastPosition.line, lastPosition.character, documentEnd.line, documentEnd.character));

			return text;
		}
		catch (ex) {
			await vscode.window.showErrorMessage('Unable to show comparison');
			return null;
		}
	}
}