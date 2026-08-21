consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { isEqual } from '../../../../base/common/resources.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { isIChatSessionFileChange2 } from '../../../../workbench/contrib/chat/common/chatSessionsService.js';
import { ISessionFileChange } from '../../../services/sessions/common/session.js';

export interface IChangesEditorLabels {
	readonly label: string;
	readonly description: string;
}

interface IChangesEditorFileStats {
	readonly insertions: number;
	readonly deletions: number;
}

export function getChangesEditorFileStats(resource: URI, changes: readonly ISessionFileChange[]): IChangesEditorFileStats | undefined {
	consoleObservableLogger.debug(`>>> Entering getChangesEditorFileStats(resource=${resource},changes=${changes})`);
	const change = changes.find(change => {
		const resources = isIChatSessionFileChange2(change)
			? [change.uri, change.modifiedUri, change.originalUri]
			: [change.modifiedUri, change.originalUri];
	consoleObservableLogger.debug(`<<< Exiting getChangesEditorFileStats(resource=${resource},changes=${changes})`);
		return resources.some(candidate => candidate && isEqual(candidate, resource));
	});
	return change ? { insertions: change.insertions, deletions: change.deletions } : undefined;
}

function getChangesEditorDescription(uri: URI, label: string, labelService: Pick<ILabelService, 'getUriLabel' | 'getSeparator'>): string {
	const fullLabel = labelService.getUriLabel(uri, { relative: true });
	consoleObservableLogger.debug(`getChangesEditorDescription(uri=${uri},label=${label},labelService=${labelService}): fullLabel → ${fullLabel}`);
	const separator = labelService.getSeparator(uri.scheme, uri.authority);
	consoleObservableLogger.debug(`getChangesEditorDescription(uri=${uri},label=${label},labelService=${labelService}): separator → ${separator}`);
	const lastSeparatorIndex = fullLabel.lastIndexOf(separator);
	consoleObservableLogger.debug(`getChangesEditorDescription(uri=${uri},label=${label},labelService=${labelService}): lastSeparatorIndex → ${lastSeparatorIndex}`);

	if (lastSeparatorIndex < 0) {
		consoleObservableLogger.debug(`>>> Entering getChangesEditorDescription(uri=${uri},label=${label},labelService=${labelService})`);
	consoleObservableLogger.debug(`<<< Exiting getChangesEditorDescription(uri=${uri},label=${label},labelService=${labelService})`);
		return fullLabel === label ? '' : fullLabel;
	}

	return fullLabel.slice(0, lastSeparatorIndex);
}

export function getChangesEditorLabels(uri: URI, labelService: Pick<ILabelService, 'getUriBasenameLabel' | 'getUriLabel' | 'getSeparator'>): IChangesEditorLabels {
	consoleObservableLogger.debug(`>>> Entering getChangesEditorLabels(uri=${uri},labelService=${labelService})`);
	const label = labelService.getUriBasenameLabel(uri);
	consoleObservableLogger.debug(`<<< Exiting getChangesEditorLabels(uri=${uri},labelService=${labelService})`);
	return {
		label,
		description: getChangesEditorDescription(uri, label, labelService),
	};
}
