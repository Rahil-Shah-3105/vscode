consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../../../base/common/event.js';
import { Disposable } from '../../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../../base/common/themables.js';
import { IChatToolInvocation, IChatToolInvocationSerialized, ToolConfirmKind } from '../../../../common/chatService/chatService.js';
import { IChatCodeBlockInfo } from '../../../chat.js';

export abstract class BaseChatToolInvocationSubPart extends Disposable {
	protected static idPool = 0;
	public abstract readonly domNode: HTMLElement;

	protected _onNeedsRerender = this._register(new Emitter<void>());
	public readonly onNeedsRerender = this._onNeedsRerender.event;

	public abstract codeblocks: IChatCodeBlockInfo[];

	private readonly _codeBlocksPartId = 'tool-' + (BaseChatToolInvocationSubPart.idPool++);

	public get codeblocksPartId() {
		consoleObservableLogger.debug('>>> Entering codeblocksPartId()');
		consoleObservableLogger.debug('<<< Exiting codeblocksPartId()');
		return this._codeBlocksPartId;
	}

	constructor(
		protected readonly toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(toolInvocation=${toolInvocation})`);
	}

	protected getIcon() {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		const toolInvocation = this.toolInvocation;
		const confirmState = IChatToolInvocation.executionConfirmedOrDenied(toolInvocation);
		consoleObservableLogger.debug(`getIcon(): confirmState → ${confirmState}`);
		const isSkipped = confirmState?.type === ToolConfirmKind.Skipped;
		if (isSkipped) {
		consoleObservableLogger.debug('<<< Exiting getIcon()');
			return Codicon.circleSlash;
		}

		return confirmState?.type === ToolConfirmKind.Denied ?
			Codicon.error :
			IChatToolInvocation.isComplete(toolInvocation) ?
				Codicon.check : ThemeIcon.modify(Codicon.loading, 'spin');
	}

	/**
	 * Like {@link getIcon} but never returns the looping loading spinner — progress rows convey
	 * activity via shimmer instead, so an in-progress row uses a (hidden) check rather than a spinner.
	 */
	protected getProgressIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getProgressIcon()');
		const icon = this.getIcon();
		consoleObservableLogger.debug(`getProgressIcon(): icon → ${icon}`);
		consoleObservableLogger.debug('<<< Exiting getProgressIcon()');
		return ThemeIcon.isEqual(icon, ThemeIcon.modify(Codicon.loading, 'spin')) ? Codicon.check : icon;
	}
}
