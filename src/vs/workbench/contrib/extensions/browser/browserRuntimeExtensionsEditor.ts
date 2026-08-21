consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Action } from '../../../../base/common/actions.js';
import { IExtensionHostProfile } from '../../../services/extensions/common/extensions.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { AbstractRuntimeExtensionsEditor, IRuntimeExtension } from './abstractRuntimeExtensionsEditor.js';
import { ReportExtensionIssueAction } from '../common/reportExtensionIssueAction.js';

export class RuntimeExtensionsEditor extends AbstractRuntimeExtensionsEditor {

	protected _getProfileInfo(): IExtensionHostProfile | null {
		consoleObservableLogger.debug('>>> Entering _getProfileInfo()');
		consoleObservableLogger.debug('<<< Exiting _getProfileInfo()');
		return null;
	}

	protected _getUnresponsiveProfile(extensionId: ExtensionIdentifier): IExtensionHostProfile | undefined {
		consoleObservableLogger.debug(`>>> Entering _getUnresponsiveProfile(extensionId=${extensionId})`);
		consoleObservableLogger.debug(`<<< Exiting _getUnresponsiveProfile(extensionId=${extensionId})`);
		return undefined;
	}

	protected _createSlowExtensionAction(element: IRuntimeExtension): Action | null {
		consoleObservableLogger.debug(`>>> Entering _createSlowExtensionAction(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting _createSlowExtensionAction(element=${element})`);
		return null;
	}

	protected _createReportExtensionIssueAction(element: IRuntimeExtension): Action | null {
		if (element.marketplaceInfo) {
			consoleObservableLogger.debug(`>>> Entering _createReportExtensionIssueAction(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting _createReportExtensionIssueAction(element=${element})`);
			return this._instantiationService.createInstance(ReportExtensionIssueAction, element.description);
		}
		return null;
	}
}
