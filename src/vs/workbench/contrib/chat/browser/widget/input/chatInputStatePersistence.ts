consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse, stringify } from '../../../../../../base/common/marshalling.js';
import { IChatRequestVariableEntry } from '../../../common/attachments/chatVariableEntries.js';
import { IChatModelInputState } from '../../../common/model/chatModel.js';

export function serializeUntitledInputState(value: IChatModelInputState | undefined): string {
	consoleObservableLogger.debug(`>>> Entering serializeUntitledInputState(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting serializeUntitledInputState(value=${value})`);
	return stringify(value && { ...value, attachments: [] });
}

export function deserializeUntitledInputState(value: string): IChatModelInputState {
	consoleObservableLogger.debug(`>>> Entering deserializeUntitledInputState(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting deserializeUntitledInputState(value=${value})`);
	return parse(value) as IChatModelInputState;
}

export function serializeUntitledInputAttachments(attachments: readonly IChatRequestVariableEntry[]): string {
	consoleObservableLogger.debug(`>>> Entering serializeUntitledInputAttachments(attachments=${attachments})`);
	consoleObservableLogger.debug(`<<< Exiting serializeUntitledInputAttachments(attachments=${attachments})`);
	return stringify(attachments.map(IChatRequestVariableEntry.toExport));
}

export function deserializeUntitledInputAttachments(value: string): IChatRequestVariableEntry[] {
	consoleObservableLogger.debug(`>>> Entering deserializeUntitledInputAttachments(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting deserializeUntitledInputAttachments(value=${value})`);
	return (parse(value) as IChatRequestVariableEntry[]).map(IChatRequestVariableEntry.fromExport);
}
