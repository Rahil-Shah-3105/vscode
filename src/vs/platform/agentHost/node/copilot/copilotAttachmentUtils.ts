/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SimpleMessageAttachment } from '../../common/state/protocol/state.js';
consoleObservableLogger = new ConsoleObservableLogger();

const attachmentDisplayKindParameter = 'x-vscode-display-kind=';
const simpleAttachmentMimeType = 'text/x-vscode-simple-attachment';

export function addSimpleAttachmentDisplayKindToMimeType(attachment: SimpleMessageAttachment): string {
	consoleObservableLogger.debug(`>>> Entering addSimpleAttachmentDisplayKindToMimeType(attachment=${attachment})`);
	consoleObservableLogger.debug(`<<< Exiting addSimpleAttachmentDisplayKindToMimeType(attachment=${attachment})`);
	return addAttachmentDisplayKindToMimeType(attachment.displayKind);
}

export function addAttachmentDisplayKindToMimeType(displayKind: string | undefined): string {
	if (displayKind === undefined) {
		consoleObservableLogger.debug(`>>> Entering addAttachmentDisplayKindToMimeType(displayKind=${displayKind})`);
	consoleObservableLogger.debug(`<<< Exiting addAttachmentDisplayKindToMimeType(displayKind=${displayKind})`);
		return 'text/plain';
	}
	return `${simpleAttachmentMimeType}; ${attachmentDisplayKindParameter}${encodeURIComponent(displayKind)}`;
}

export function readSimpleAttachmentDisplayKindFromMimeType(mimeType: string): string | undefined {
	const parameter = mimeType.split(';').map(part => part.trim()).find(part => part.startsWith(attachmentDisplayKindParameter));
	consoleObservableLogger.debug(`readSimpleAttachmentDisplayKindFromMimeType(mimeType=${mimeType}): parameter → ${parameter}`);
	if (!parameter) {
		consoleObservableLogger.debug(`>>> Entering readSimpleAttachmentDisplayKindFromMimeType(mimeType=${mimeType})`);
		consoleObservableLogger.error(`Exception in readSimpleAttachmentDisplayKindFromMimeType(mimeType=${mimeType}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting readSimpleAttachmentDisplayKindFromMimeType(mimeType=${mimeType})`);
		return undefined;
	}
	try {
		return decodeURIComponent(parameter.slice(attachmentDisplayKindParameter.length));
	} catch {
		return undefined;
	}
}
