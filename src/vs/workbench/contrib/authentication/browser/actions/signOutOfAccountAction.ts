/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Severity from '../../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../../nls.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IAuthenticationAccessService } from '../../../../services/authentication/browser/authenticationAccessService.js';
import { IAuthenticationUsageService } from '../../../../services/authentication/browser/authenticationUsageService.js';
import { IAuthenticationService } from '../../../../services/authentication/common/authentication.js';

export class SignOutOfAccountAction extends Action2 {
	constructor() {
		super({
			id: '_signOutOfAccount',
			title: localize('signOutOfAccount', "Sign out of account"),
			f1: false
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor, { providerId, accountLabel }: { providerId: string; accountLabel: string }): Promise<void> {
		const authenticationService = accessor.get(IAuthenticationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): authenticationService → ${authenticationService}`);
		const authenticationUsageService = accessor.get(IAuthenticationUsageService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): authenticationUsageService → ${authenticationUsageService}`);
		const authenticationAccessService = accessor.get(IAuthenticationAccessService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): authenticationAccessService → ${authenticationAccessService}`);
		const dialogService = accessor.get(IDialogService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): dialogService → ${dialogService}`);

		if (!providerId || !accountLabel) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			throw new Error('Invalid arguments. Expected: { providerId: string; accountLabel: string }');
		}

		const allSessions = await authenticationService.getSessions(providerId);
		consoleObservableLogger.debug(`run(accessor=${accessor}): allSessions → ${allSessions}`);
		const sessions = allSessions.filter(s => s.account.label === accountLabel);
		consoleObservableLogger.debug(`run(accessor=${accessor}): sessions → ${sessions}`);

		const accountUsages = authenticationUsageService.readAccountUsages(providerId, accountLabel);

		const { confirmed } = await dialogService.confirm({
			type: Severity.Info,
			message: accountUsages.length
				? localize('signOutMessage', "The account '{0}' has been used by: \n\n{1}\n\n Sign out from these extensions?", accountLabel, accountUsages.map(usage => usage.extensionName).join('\n'))
				: localize('signOutMessageSimple', "Sign out of '{0}'?", accountLabel),
			primaryButton: localize({ key: 'signOut', comment: ['&& denotes a mnemonic'] }, "&&Sign Out")
		});

		consoleObservableLogger.debug(`run(accessor=${accessor}): accountUsages → ${accountUsages}`);
		if (confirmed) {
			const removeSessionPromises = sessions.map(session => authenticationService.removeSession(providerId, session.id));
			consoleObservableLogger.debug(`run(accessor=${accessor}): removeSessionPromises → ${removeSessionPromises}`);
			await Promise.all(removeSessionPromises);
			authenticationUsageService.removeAccountUsage(providerId, accountLabel);
			authenticationAccessService.removeAllowedExtensions(providerId, accountLabel);
		}
	}
}
