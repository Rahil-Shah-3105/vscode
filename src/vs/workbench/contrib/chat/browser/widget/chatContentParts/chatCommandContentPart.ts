/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Button } from '../../../../../../base/browser/ui/button/button.js';
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../../nls.js';
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
import { defaultButtonStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
import { IChatProgressRenderableResponseContent } from '../../../common/model/chatModel.js';
import { IChatCommandButton } from '../../../common/chatService/chatService.js';
import { isResponseVM } from '../../../common/model/chatViewModel.js';
import { Command } from '../../../../../../editor/common/languages.js';

const $ = dom.$;

export class ChatCommandButtonContentPart extends Disposable implements IChatContentPart {
	public readonly domNode: HTMLElement;

	constructor(
		commandButton: IChatCommandButton,
		context: IChatContentPartRenderContext,
		@ICommandService private readonly commandService: ICommandService
	) {
		super();

		this.domNode = $('.chat-command-button');
		const enabled = !isResponseVM(context.element) || !context.element.isStale;

		consoleObservableLogger.debug(`constructor(commandButton=${commandButton},context=${context},commandService=${commandService}): enabled → ${enabled}`);
		// Render the primary button
		this.renderButton(this.domNode, commandButton.command, enabled);

		// Render additional buttons if any
		if (commandButton.additionalCommands) {
			for (const command of commandButton.additionalCommands) {
				this.renderButton(this.domNode, command, enabled, true);
			}
		}
	}

	private renderButton(container: HTMLElement, command: Command, enabled: boolean, secondary?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering renderButton(container=${container},command=${command},enabled=${enabled},secondary=${secondary})`);
		const tooltip = enabled ?
			command.tooltip :
			localize('commandButtonDisabled', "Button not available in restored chat");
		const button = this._register(new Button(container, { ...defaultButtonStyles, supportIcons: true, title: tooltip, secondary }));
		consoleObservableLogger.debug(`renderButton(container=${container},command=${command},enabled=${enabled},secondary=${secondary}): button → ${button}`);
		button.label = command.title;
		button.enabled = enabled;
		consoleObservableLogger.debug(`renderButton(container=${container},command=${command},enabled=${enabled},secondary=${secondary}): button.label → ${button.label}`);
		consoleObservableLogger.debug(`renderButton(container=${container},command=${command},enabled=${enabled},secondary=${secondary}): button.enabled → ${button.enabled}`);

		// TODO still need telemetry for command buttons
		this._register(button.onDidClick(() => this.commandService.executeCommand(command.id, ...(command.arguments ?? []))));
		consoleObservableLogger.debug(`<<< Exiting renderButton(container=${container},command=${command},enabled=${enabled},secondary=${secondary})`);
	}

	hasSameContent(other: IChatProgressRenderableResponseContent): boolean {
		consoleObservableLogger.debug(`>>> Entering hasSameContent(other=${other})`);
		// No other change allowed for this content type
		consoleObservableLogger.debug(`<<< Exiting hasSameContent(other=${other})`);
		return other.kind === 'command';
	}
}
