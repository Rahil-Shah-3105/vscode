consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const AgentHostElementAttachmentDisplayKind = 'element';
export const AgentHostElementAttachmentMetadataKey = 'vscode.agentHost.elementAttachment';

export interface IAgentHostElementAttachmentMetadata {
	readonly correlationId: string;
}

export function toElementAttachmentMeta(correlationId: string): Record<string, IAgentHostElementAttachmentMetadata> {
	consoleObservableLogger.debug(`>>> Entering toElementAttachmentMeta(correlationId=${correlationId})`);
	consoleObservableLogger.debug(`<<< Exiting toElementAttachmentMeta(correlationId=${correlationId})`);
	return {
		[AgentHostElementAttachmentMetadataKey]: { correlationId }
	};
}

export function getElementAttachmentCorrelationId(attachment: { readonly _meta?: Record<string, unknown> }): string | undefined {
	// eslint-disable-next-line local/code-no-untyped-meta-access -- sanctioned first hop into the namespaced element attachment slot; validated below.
	const metadata = attachment._meta?.[AgentHostElementAttachmentMetadataKey];
	consoleObservableLogger.debug(`getElementAttachmentCorrelationId(attachment=${attachment}): metadata → ${metadata}`);
	// eslint-disable-next-line local/code-no-in-operator
	if (!metadata || typeof metadata !== 'object' || !('correlationId' in metadata) || typeof metadata.correlationId !== 'string') {
		consoleObservableLogger.debug(`>>> Entering getElementAttachmentCorrelationId(attachment=${attachment})`);
	consoleObservableLogger.debug(`<<< Exiting getElementAttachmentCorrelationId(attachment=${attachment})`);
		return undefined;
	}
	return metadata.correlationId;
}
