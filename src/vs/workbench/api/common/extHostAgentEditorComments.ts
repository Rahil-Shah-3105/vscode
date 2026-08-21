/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import { Emitter } from '../../../base/common/event.js';
import { ExtHostAgentEditorCommentsShape, IAgentEditorCommentDto, IMainContext, MainContext, MainThreadAgentEditorCommentsShape } from './extHost.protocol.js';
import * as typeConvert from './extHostTypeConverters.js';
consoleObservableLogger = new ConsoleObservableLogger();

class ExtHostAgentEditorCommentsProvider implements vscode.AgentEditorCommentsProvider {

	private readonly _onDidChange = new Emitter<void>();
	readonly onDidChange = this._onDidChange.event;
	private readonly _onDidRevealComment = new Emitter<string>();
	readonly onDidRevealComment = this._onDidRevealComment.event;

	private _comments: readonly vscode.AgentEditorComment[] = [];
	get comments(): readonly vscode.AgentEditorComment[] { return this._comments; }

	private _acceptsComments = false;
	get acceptsComments(): boolean { return this._acceptsComments; }

	constructor(
		private readonly handle: number,
		private readonly proxy: MainThreadAgentEditorCommentsShape,
		private readonly onDispose: (handle: number) => void
	) { }

	$acceptComments(comments: IAgentEditorCommentDto[], acceptsComments: boolean): void {
		consoleObservableLogger.debug(`>>> Entering $acceptComments(comments=${comments},acceptsComments=${acceptsComments})`);
		this._comments = comments.map(comment => Object.freeze({
			id: comment.id,
			range: typeConvert.Range.to(comment.range),
			body: comment.body,
			author: comment.author,
		} satisfies vscode.AgentEditorComment));
		this._acceptsComments = acceptsComments;
		this._onDidChange.fire();
		consoleObservableLogger.debug(`$acceptComments(comments=${comments},acceptsComments=${acceptsComments}): this._acceptsComments → ${this._acceptsComments}`);
	}

	$revealComment(id: string): void {
		consoleObservableLogger.debug(`>>> Entering $revealComment(id=${id})`);
		this._onDidRevealComment.fire(id);
		consoleObservableLogger.debug(`<<< Exiting $revealComment(id=${id})`);
	}

	addComment(range: vscode.Range, body: string): void {
		consoleObservableLogger.debug(`>>> Entering addComment(range=${range},body=${body})`);
		this.proxy.$addComment(this.handle, typeConvert.Range.from(range), body);
		consoleObservableLogger.debug(`<<< Exiting addComment(range=${range},body=${body})`);
	}

	deleteComment(id: string): void {
		consoleObservableLogger.debug(`>>> Entering deleteComment(id=${id})`);
		this.proxy.$deleteComment(this.handle, id);
		consoleObservableLogger.debug(`<<< Exiting deleteComment(id=${id})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.proxy.$disposeAgentEditorComments(this.handle);
		this._onDidChange.dispose();
		this._onDidRevealComment.dispose();
		this.onDispose(this.handle);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class ExtHostAgentEditorComments implements ExtHostAgentEditorCommentsShape {
	private static handlePool = 0;

	private readonly proxy: MainThreadAgentEditorCommentsShape;
	private readonly providers = new Map<number, ExtHostAgentEditorCommentsProvider>();

	constructor(mainContext: IMainContext) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext})`);
		this.proxy = mainContext.getProxy(MainContext.MainThreadAgentEditorComments);
	}

	createAgentEditorComments(uri: vscode.Uri): vscode.AgentEditorCommentsProvider {
		consoleObservableLogger.debug(`>>> Entering createAgentEditorComments(uri=${uri})`);
		const handle = ExtHostAgentEditorComments.handlePool++;
		const provider = new ExtHostAgentEditorCommentsProvider(handle, this.proxy, h => this.providers.delete(h));
		consoleObservableLogger.debug(`createAgentEditorComments(uri=${uri}): provider → ${provider}`);
		this.providers.set(handle, provider);
		this.proxy.$createAgentEditorComments(handle, uri);
		consoleObservableLogger.debug(`<<< Exiting createAgentEditorComments(uri=${uri})`);
		return provider;
	}

	$acceptAgentEditorComments(handle: number, comments: IAgentEditorCommentDto[], acceptsComments: boolean): void {
		this.providers.get(handle)?.$acceptComments(comments, acceptsComments);
		consoleObservableLogger.debug(`<<< Exiting $acceptAgentEditorComments(handle=${handle},comments=${comments},acceptsComments=${acceptsComments})`);
	}

	$revealAgentEditorComment(handle: number, id: string): void {
		this.providers.get(handle)?.$revealComment(id);
		consoleObservableLogger.debug(`<<< Exiting $revealAgentEditorComment(handle=${handle},id=${id})`);
	}
}
