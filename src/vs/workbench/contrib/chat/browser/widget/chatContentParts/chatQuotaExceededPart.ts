/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Button } from '../../../../../../base/browser/ui/button/button.js';
import { WorkbenchActionExecutedClassification, WorkbenchActionExecutedEvent } from '../../../../../../base/common/actions.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { MarkdownString } from '../../../../../../base/common/htmlContent.js';
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { assertType } from '../../../../../../base/common/types.js';
import { IMarkdownRenderer } from '../../../../../../platform/markdown/browser/markdownRenderer.js';
import { localize } from '../../../../../../nls.js';
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
import { ITelemetryService } from '../../../../../../platform/telemetry/common/telemetry.js';
import { defaultButtonStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
import { ChatEntitlement, IChatEntitlementService } from '../../../../../services/chat/common/chatEntitlementService.js';
import { IChatErrorDetailsPart, IChatRendererContent, IChatResponseViewModel } from '../../../common/model/chatViewModel.js';
import { IChatContentPart } from './chatContentParts.js';

const $ = dom.$;

export class ChatQuotaExceededPart extends Disposable implements IChatContentPart {

	readonly domNode: HTMLElement;

	constructor(
		element: IChatResponseViewModel,
		private readonly content: IChatErrorDetailsPart,
		renderer: IMarkdownRenderer,
		@ICommandService commandService: ICommandService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IChatEntitlementService chatEntitlementService: IChatEntitlementService
	) {
		super();

		const errorDetails = element.errorDetails;
		assertType(!!errorDetails, 'errorDetails');

		this.domNode = $('.chat-quota-error-widget');
		const icon = dom.append(this.domNode, $('span'));
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.warning));
		consoleObservableLogger.debug(`constructor(element=${element},content=${content},renderer=${renderer},commandService=${commandService},telemetryService=${telemetryService},chatEntitlementService=${chatEntitlementService}): icon → ${icon}`);

		const messageContainer = dom.append(this.domNode, $('.chat-quota-error-message'));
		consoleObservableLogger.debug(`constructor(element=${element},content=${content},renderer=${renderer},commandService=${commandService},telemetryService=${telemetryService},chatEntitlementService=${chatEntitlementService}): messageContainer → ${messageContainer}`);
		const markdownContent = this._register(renderer.render(new MarkdownString(errorDetails.message)));
		consoleObservableLogger.debug(`constructor(element=${element},content=${content},renderer=${renderer},commandService=${commandService},telemetryService=${telemetryService},chatEntitlementService=${chatEntitlementService}): markdownContent → ${markdownContent}`);
		dom.append(messageContainer, markdownContent.element);

		let primaryButtonLabel: string | undefined;
		switch (chatEntitlementService.entitlement) {
			case ChatEntitlement.EDU:
			case ChatEntitlement.Pro:
			case ChatEntitlement.ProPlus:
			case ChatEntitlement.Max:
				primaryButtonLabel = localize('manageBudget', "Manage Budget");
				break;
			case ChatEntitlement.Free:
				primaryButtonLabel = localize('upgradeToCopilotPro', "Upgrade to GitHub Copilot Pro");
				break;
		}

		if (primaryButtonLabel) {
			const primaryButton = this._register(new Button(messageContainer, { ...defaultButtonStyles, supportIcons: true }));
			consoleObservableLogger.debug(`constructor(element=${element},content=${content},renderer=${renderer},commandService=${commandService},telemetryService=${telemetryService},chatEntitlementService=${chatEntitlementService}): primaryButton → ${primaryButton}`);
			primaryButton.label = primaryButtonLabel;
			primaryButton.element.classList.add('chat-quota-error-button');
			consoleObservableLogger.debug(`constructor(element=${element},content=${content},renderer=${renderer},commandService=${commandService},telemetryService=${telemetryService},chatEntitlementService=${chatEntitlementService}): primaryButton.label → ${primaryButton.label}`);

			this._register(primaryButton.onDidClick(async () => {
				const commandId = chatEntitlementService.entitlement === ChatEntitlement.Free ? 'workbench.action.chat.upgradePlan' : 'workbench.action.chat.manageAdditionalSpend';
				consoleObservableLogger.debug(`constructor(element=${element},content=${content},renderer=${renderer},commandService=${commandService},telemetryService=${telemetryService},chatEntitlementService=${chatEntitlementService}): commandId → ${commandId}`);
				telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>('workbenchActionExecuted', { id: commandId, from: 'chat-response' });
				await commandService.executeCommand(commandId);
			}));
		}
	}

	hasSameContent(other: IChatRendererContent): boolean {
		consoleObservableLogger.debug(`>>> Entering hasSameContent(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting hasSameContent(other=${other})`);
		return other.kind === this.content.kind && !!other.errorDetails.isQuotaExceeded;
	}

	addDisposable(disposable: IDisposable): void {
		consoleObservableLogger.debug(`>>> Entering addDisposable(disposable=${disposable})`);
		this._register(disposable);
		consoleObservableLogger.debug(`<<< Exiting addDisposable(disposable=${disposable})`);
	}
}
