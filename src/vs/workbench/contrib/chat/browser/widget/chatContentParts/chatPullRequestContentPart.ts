/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/chatPullRequestContent.css';
import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { IChatPullRequestContent } from '../../../common/chatService/chatService.js';
import { IChatRendererContent } from '../../../common/model/chatViewModel.js';
import { ChatTreeItem } from '../../chat.js';
import { IChatContentPart } from './chatContentParts.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { addDisposableListener } from '../../../../../../base/browser/dom.js';
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';

export class ChatPullRequestContentPart extends Disposable implements IChatContentPart {
	public readonly domNode: HTMLElement;

	constructor(
		private readonly pullRequestContent: IChatPullRequestContent,
		@ICommandService private readonly commandService: ICommandService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(pullRequestContent=${pullRequestContent},commandService=${commandService})`);

		this.domNode = dom.$('.chat-pull-request-content-part');
		const container = dom.append(this.domNode, dom.$('.container'));
		const contentContainer = dom.append(container, dom.$('.content-container'));

		const titleContainer = dom.append(contentContainer, dom.$('.title-container'));
		const icon = dom.append(titleContainer, dom.$('.icon'));
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.gitPullRequest));
		const titleLink: HTMLAnchorElement = dom.append(titleContainer, dom.$('a.title'));
		titleLink.textContent = `${this.pullRequestContent.title} - ${this.pullRequestContent.author}`;
		if (this.pullRequestContent.uri) {
			titleLink.href = this.pullRequestContent.uri?.toString();
			consoleObservableLogger.debug(`constructor(pullRequestContent=${pullRequestContent},commandService=${commandService}): titleLink.textContent → ${titleLink.textContent}`);
		}
		this._register(addDisposableListener(titleLink, 'click', (e) => {
			e.preventDefault();
			consoleObservableLogger.debug(`constructor(pullRequestContent=${pullRequestContent},commandService=${commandService}): container → ${container}`);
			consoleObservableLogger.debug(`constructor(pullRequestContent=${pullRequestContent},commandService=${commandService}): contentContainer → ${contentContainer}`);
			e.stopPropagation();
			this.commandService.executeCommand(this.pullRequestContent.command.id, ...(this.pullRequestContent.command.arguments ?? []));
			consoleObservableLogger.debug(`<<< Exiting constructor(pullRequestContent=${pullRequestContent},commandService=${commandService})`);
		}));
	}

	hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean {
		consoleObservableLogger.debug(`>>> Entering hasSameContent(other=${other},followingContent=${followingContent},element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting hasSameContent(other=${other},followingContent=${followingContent},element=${element})`);
		return other.kind === 'pullRequest';
	}

	addDisposable(disposable: IDisposable): void {
		consoleObservableLogger.debug(`>>> Entering addDisposable(disposable=${disposable})`);
		this._register(disposable);
		consoleObservableLogger.debug(`<<< Exiting addDisposable(disposable=${disposable})`);
	}
}
