/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Disposable } from '../util/dispose';
import { isMarkdownFile } from '../util/file';
import { ResourceMap } from '../util/resourceMap';

export interface LastScrollLocation {
	readonly line: number;
	readonly uri: vscode.Uri;
}

export class TopmostLineMonitor extends Disposable {

	readonly #pendingUpdates = new ResourceMap<number>();
	readonly #throttle = 50;
	readonly #previousTextEditorInfo = new ResourceMap<LastScrollLocation>();
	readonly #previousStaticEditorInfo = new ResourceMap<LastScrollLocation>();

	constructor() {
		super();
		logger.debug('>>> Entering constructor()');

		if (vscode.window.activeTextEditor) {
			const line = getVisibleLine(vscode.window.activeTextEditor);
			this.setPreviousTextEditorLine({ uri: vscode.window.activeTextEditor.document.uri, line: line ?? 0 });
		}

		this._register(vscode.window.onDidChangeTextEditorVisibleRanges(event => {
			if (isMarkdownFile(event.textEditor.document)) {
				const line = getVisibleLine(event.textEditor);
				logger.debug(`constructor(): line → ${line}`);
				if (typeof line === 'number') {
					this.updateLine(event.textEditor.document.uri, line);
					this.setPreviousTextEditorLine({ uri: event.textEditor.document.uri, line: line });
					logger.debug('<<< Exiting constructor()');
				}
			}
		}));
	}

	readonly #onChanged = this._register(new vscode.EventEmitter<{ readonly resource: vscode.Uri; readonly line: number }>());
	public readonly onDidChanged = this.#onChanged.event;

	public setPreviousStaticEditorLine(scrollLocation: LastScrollLocation): void {
		logger.debug(`>>> Entering setPreviousStaticEditorLine(scrollLocation=${scrollLocation})`);
		this.#previousStaticEditorInfo.set(scrollLocation.uri, scrollLocation);
		logger.debug(`<<< Exiting setPreviousStaticEditorLine(scrollLocation=${scrollLocation})`);
	}

	public getPreviousStaticEditorLineByUri(resource: vscode.Uri): number | undefined {
		logger.debug(`>>> Entering getPreviousStaticEditorLineByUri(resource=${resource})`);
		logger.debug(`<<< Exiting getPreviousStaticEditorLineByUri(resource=${resource})`);
		return this.#previousStaticEditorInfo.get(resource)?.line;
	}


	public setPreviousTextEditorLine(scrollLocation: LastScrollLocation): void {
		logger.debug(`>>> Entering setPreviousTextEditorLine(scrollLocation=${scrollLocation})`);
		this.#previousTextEditorInfo.set(scrollLocation.uri, scrollLocation);
		logger.debug(`<<< Exiting setPreviousTextEditorLine(scrollLocation=${scrollLocation})`);
	}

	public getPreviousTextEditorLineByUri(resource: vscode.Uri): number | undefined {
		logger.debug(`>>> Entering getPreviousTextEditorLineByUri(resource=${resource})`);
		const scrollLoc = this.#previousTextEditorInfo.get(resource);
		logger.debug(`getPreviousTextEditorLineByUri(resource=${resource}): scrollLoc → ${scrollLoc}`);
		this.#previousTextEditorInfo.delete(resource);
		logger.debug(`<<< Exiting getPreviousTextEditorLineByUri(resource=${resource})`);
		return scrollLoc?.line;
	}
	public updateLine(
		resource: vscode.Uri,
		line: number
	) {
		logger.debug(`>>> Entering updateLine(resource=${resource},line=${line})`);
		if (!this.#pendingUpdates.has(resource)) {
			// schedule update
			setTimeout(() => {
				if (this.#pendingUpdates.has(resource)) {
					this.#onChanged.fire({
						resource,
						line: this.#pendingUpdates.get(resource) as number
					});
					this.#pendingUpdates.delete(resource);
				}
			}, this.#throttle);
		}

		this.#pendingUpdates.set(resource, line);
		logger.debug(`<<< Exiting updateLine(resource=${resource},line=${line})`);
	}
}

/**
 * Get the top-most visible range of `editor`.
 *
 * Returns a fractional line number based the visible character within the line.
 * Floor to get real line number
 */
export function getVisibleLine(
	editor: vscode.TextEditor
): number | undefined {
	if (!editor.visibleRanges.length) {
		return undefined;
	}

	const firstVisiblePosition = editor.visibleRanges[0].start;
	const lineNumber = firstVisiblePosition.line;
	const line = editor.document.lineAt(lineNumber);
	const progress = firstVisiblePosition.character / (line.text.length + 2);
	return lineNumber + progress;
}
