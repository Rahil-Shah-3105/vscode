consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { IObservable } from '../../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { ActionListItemKind, IActionListItem } from '../../../../../platform/actionWidget/browser/actionList.js';
import { IActionWidgetService } from '../../../../../platform/actionWidget/browser/actionWidget.js';
import { ClaudeSessionConfigKey } from '../../../../../platform/agentHost/common/claudeSessionConfigKeys.js';
import { SessionConfigPropertySchema } from '../../../../../platform/agentHost/common/state/protocol/commands.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { ISessionsProvidersService } from '../../../../services/sessions/browser/sessionsProvidersService.js';
import { IActiveSession } from '../../../../services/sessions/common/sessionsManagement.js';
import { AgentHostSessionEnumPicker, IAgentHostSessionEnumPickerItem } from './agentHostModePicker.js';
import { isWellKnownClaudePermissionModeSchema } from './agentHostPermissionPickerDelegate.js';

const CLAUDE_PERMISSION_MODE_LEARN_MORE_URL = 'https://code.claude.com/docs/en/permission-modes#available-modes';
const LEARN_MORE_VALUE = '__agentHostClaudePermissionModePicker.learnMore__';

function getClaudePermissionModeIcon(value: string | undefined): ThemeIcon | undefined {
	switch (value) {
		case 'default': return Codicon.shield;
		case 'acceptEdits': return Codicon.edit;
		case 'plan': return Codicon.lightbulb;
		case 'auto': return Codicon.sparkle;
		case 'bypassPermissions': return Codicon.warning;
		default: return undefined;
		consoleObservableLogger.debug(`<<< Exiting getClaudePermissionModeIcon(value=${value})`);
	}
}

export class AgentHostClaudePermissionModePicker extends AgentHostSessionEnumPicker {

	protected readonly _property = ClaudeSessionConfigKey.PermissionMode;
	protected readonly _pickerId = 'agentHostClaudePermissionModePicker';
	protected readonly _telemetryId = 'NewChatAgentHostClaudePermissionModePicker';

	constructor(
		session: IObservable<IActiveSession | undefined>,
		@IActionWidgetService actionWidgetService: IActionWidgetService,
		@ISessionsProvidersService sessionsProvidersService: ISessionsProvidersService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IHoverService hoverService: IHoverService,
		@IOpenerService private readonly _openerService: IOpenerService,
	) {
		super(session, actionWidgetService, sessionsProvidersService, telemetryService, hoverService);
	}

	protected _isWellKnownSchema(schema: SessionConfigPropertySchema): boolean {
		consoleObservableLogger.debug(`>>> Entering _isWellKnownSchema(schema=${schema})`);
		consoleObservableLogger.debug(`<<< Exiting _isWellKnownSchema(schema=${schema})`);
		return isWellKnownClaudePermissionModeSchema(schema);
	}

	protected _getTriggerIcon(value: string | undefined): ThemeIcon | undefined {
		consoleObservableLogger.debug(`>>> Entering _getTriggerIcon(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting _getTriggerIcon(value=${value})`);
		return getClaudePermissionModeIcon(value);
	}

	protected _getActionItemIcon(item: IAgentHostSessionEnumPickerItem): ThemeIcon | undefined {
		consoleObservableLogger.debug(`>>> Entering _getActionItemIcon(item=${item})`);
		consoleObservableLogger.debug(`<<< Exiting _getActionItemIcon(item=${item})`);
		return getClaudePermissionModeIcon(item.value);
	}

	protected _getTriggerAriaLabel(label: string): string {
		consoleObservableLogger.debug(`>>> Entering _getTriggerAriaLabel(label=${label})`);
		consoleObservableLogger.debug(`<<< Exiting _getTriggerAriaLabel(label=${label})`);
		return localize('agentHostClaudePermissionModePicker.triggerAriaLabel', "Pick Approvals, {0}", label);
	}

	protected _getWidgetAriaLabel(): string {
		consoleObservableLogger.debug('>>> Entering _getWidgetAriaLabel()');
		consoleObservableLogger.debug('<<< Exiting _getWidgetAriaLabel()');
		return localize('agentHostClaudePermissionModePicker.ariaLabel', "Approvals Picker");
	}

	protected override _getFooterActionItems(): readonly IActionListItem<IAgentHostSessionEnumPickerItem>[] {
		consoleObservableLogger.debug('>>> Entering _getFooterActionItems()');
		const learnMoreLabel = localize('permissions.learnMore', "Learn more about permissions");
		consoleObservableLogger.debug(`_getFooterActionItems(): learnMoreLabel → ${learnMoreLabel}`);
		return [
			{
				kind: ActionListItemKind.Separator,
				label: '',
			},
			{
				kind: ActionListItemKind.Action,
				label: learnMoreLabel,
				group: { title: '', icon: Codicon.blank },
				item: {
					value: LEARN_MORE_VALUE,
					label: learnMoreLabel,
				},
			},
		];
	}

	protected override _handleFooterActionItem(item: IAgentHostSessionEnumPickerItem): boolean {
		if (item.value !== LEARN_MORE_VALUE) {
			consoleObservableLogger.debug(`>>> Entering _handleFooterActionItem(item=${item})`);
			consoleObservableLogger.debug(`<<< Exiting _handleFooterActionItem(item=${item})`);
			return false;
		}
		void this._openerService.open(URI.parse(CLAUDE_PERMISSION_MODE_LEARN_MORE_URL));
		return true;
	}
}
