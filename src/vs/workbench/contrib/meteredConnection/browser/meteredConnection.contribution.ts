/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { METERED_CONNECTION_SETTING_KEY, MeteredConnectionSettingValue } from '../../../../platform/meteredConnection/common/meteredConnection.js';
import { IQuickInputService, IQuickPickItem } from '../../../../platform/quickinput/common/quickInput.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { MeteredConnectionStatusContribution } from './meteredConnectionStatus.js';

import '../../../../platform/meteredConnection/common/meteredConnection.config.contribution.js';
consoleObservableLogger = new ConsoleObservableLogger();

registerWorkbenchContribution2(MeteredConnectionStatusContribution.ID, MeteredConnectionStatusContribution, WorkbenchPhase.AfterRestored);

registerAction2(class ConfigureMeteredConnectionAction extends Action2 {

	static readonly ID = 'workbench.action.configureMeteredConnection';

	constructor() {
		super({
			id: ConfigureMeteredConnectionAction.ID,
			title: localize2('configureMeteredConnection', 'Configure Metered Connection'),
			f1: true
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): quickInputService → ${quickInputService}`);
		const configurationService = accessor.get(IConfigurationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): configurationService → ${configurationService}`);

		const currentValue = configurationService.getValue<MeteredConnectionSettingValue>(METERED_CONNECTION_SETTING_KEY);
		consoleObservableLogger.debug(`run(accessor=${accessor}): currentValue → ${currentValue}`);

		const picks: (IQuickPickItem & { value: MeteredConnectionSettingValue })[] = [
			{
				value: 'auto',
				label: localize('meteredConnection.auto', "Auto"),
				description: localize('meteredConnection.auto.description', "Detect metered connections automatically"),
				picked: currentValue === 'auto'
			},
			{
				value: 'on',
				label: localize('meteredConnection.on', "On"),
				description: localize('meteredConnection.on.description', "Always treat the connection as metered"),
				picked: currentValue === 'on'
			},
			{
				value: 'off',
				label: localize('meteredConnection.off', "Off"),
				description: localize('meteredConnection.off.description', "Never treat the connection as metered"),
				picked: currentValue === 'off'
			}
		];

		const pick = await quickInputService.pick(picks, {
			placeHolder: localize('meteredConnection.placeholder', "Select Metered Connection Mode"),
			activeItem: picks.find(p => p.picked)
		});

		consoleObservableLogger.debug(`run(accessor=${accessor}): pick → ${pick}`);
		if (pick) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			await configurationService.updateValue(METERED_CONNECTION_SETTING_KEY, pick.value);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
		}
	}
});
